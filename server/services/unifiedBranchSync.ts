/**
 * Central Control Plane — Unified Master Branch Synchronization Service
 *
 * Ensures a Single Source of Truth across Monitoring (branches),
 * Branch Network & SIM Fleet (branch_network_records), and
 * Branch IT Assets (branch_it_assets).
 *
 * Adding, editing, closing, renaming, or deleting a branch in one place
 * propagates automatically across all connected modules.
 */

import { BranchRecord, IAgentRepository } from '../repositories/types.js';
import { BranchNetworkStore } from '../repositories/branchNetworkStore.js';
import { BranchAssetStore } from '../repositories/branchAssetStore.js';
import { BranchNetworkRecord } from '../../src/types/branchNetwork.js';
import { detectBranchMetadataIssue, normalizeCityName } from '../../src/utils/cityUtils.js';

export interface UnifiedNetworkDefaults {
  router_model?: BranchNetworkRecord['router_model'];
  operator?: BranchNetworkRecord['operator'];
  vendor?: BranchNetworkRecord['vendor'];
  sim_number?: string;
  sim_serial?: string;
  service_number?: string;
  address?: string;
  district?: string;
}

export interface UnifiedBranchSyncResult {
  networkCreated: boolean;
  assetsCreated: boolean;
}

export interface BranchMetadataReconcileFix {
  branch_code: string;
  oldName: string;
  newName: string;
  oldCity: string | null;
  newCity: string | null;
  reasons: string[];
}

export interface BranchMetadataReconcileSummary {
  scanned: number;
  updatedBranches: number;
  networkRecordsUpdated: number;
  fixes: BranchMetadataReconcileFix[];
}

export class UnifiedBranchSyncService {
  constructor(
    private readonly repo: IAgentRepository,
    private readonly networkStore?: BranchNetworkStore,
    private readonly assetStore?: BranchAssetStore
  ) {}

  public async syncOnBranchCreated(
    branch: BranchRecord,
    networkDefaults?: UnifiedNetworkDefaults
  ): Promise<UnifiedBranchSyncResult> {
    let networkCreated = false;
    let assetsCreated = false;

    if (this.networkStore) {
      const res = await this.networkStore.syncFromMasterBranch({
        masterBranchId: branch.id,
        branch_code: branch.branch_code,
        name: branch.name,
        city: branch.city,
        is_active: branch.is_active,
        ...networkDefaults,
      });
      networkCreated = res.created;
    }

    if (this.assetStore) {
      const res = await this.assetStore.ensureBranchAsset(
        branch.branch_code,
        branch.name,
        branch.city
      );
      assetsCreated = res.created;
    }

    return { networkCreated, assetsCreated };
  }

  public async syncOnBranchUpdated(
    previousBranch: BranchRecord,
    updatedBranch: BranchRecord
  ): Promise<void> {
    if (this.networkStore) {
      await this.networkStore.syncFromMasterBranch({
        masterBranchId: updatedBranch.id,
        previousBranchCode: previousBranch.branch_code,
        branch_code: updatedBranch.branch_code,
        name: updatedBranch.name,
        city: updatedBranch.city,
        is_active: updatedBranch.is_active,
      });
    }

    if (this.assetStore) {
      await this.assetStore.syncBranchAssetMetadata({
        previousBranchCode: previousBranch.branch_code,
        branch_code: updatedBranch.branch_code,
        branch_name: updatedBranch.name,
        city: updatedBranch.city,
      });
    }
  }

  public async syncOnBranchDeleted(deletedBranch: BranchRecord): Promise<void> {
    if (this.networkStore) {
      await this.networkStore.deleteByMasterBranch(
        deletedBranch.id,
        deletedBranch.branch_code
      );
    }

    if (this.assetStore) {
      await this.assetStore.deleteBranchAsset(deletedBranch.branch_code);
    }
  }

  /**
   * When a branch is created or edited inside the Network & SIM view,
   * automatically ensure the master Monitoring branch and IT Assets record stay in sync.
   */
  public async syncFromNetworkRecord(
    networkRecord: BranchNetworkRecord,
    previousCode?: string | null
  ): Promise<{ masterBranch: BranchRecord | null }> {
    const cleanCode = networkRecord.branch_code.trim().toUpperCase();
    const isActive = networkRecord.status !== 'closed';
    let masterBranch: BranchRecord | null = null;

    const linkedMasterId =
      typeof networkRecord.custom_fields?.master_branch_id === 'string'
        ? networkRecord.custom_fields.master_branch_id
        : null;
    const linkedCode =
      typeof networkRecord.custom_fields?.linked_branch_code === 'string'
        ? networkRecord.custom_fields.linked_branch_code.trim().toUpperCase()
        : null;

    if (linkedMasterId) {
      masterBranch = await this.repo.findBranchById(linkedMasterId);
    }

    const customers = await this.repo.listCustomers();
    const defaultCustomer = customers[0] || null;

    if (!masterBranch && defaultCustomer) {
      const searchCodes = [linkedCode, previousCode?.trim().toUpperCase(), cleanCode].filter(
        (c): c is string => Boolean(c)
      );
      for (const code of searchCodes) {
        masterBranch = await this.repo.findBranchByCustomerAndCode(defaultCustomer.id, code);
        if (masterBranch) break;
      }
    }

    if (masterBranch) {
      // Only update branch_code if no conflict with another branch
      let targetCode = masterBranch.branch_code;
      if (cleanCode && cleanCode !== masterBranch.branch_code) {
        const collision = await this.repo.findBranchByCustomerAndCode(
          masterBranch.customer_id,
          cleanCode
        );
        if (!collision || collision.id === masterBranch.id) {
          targetCode = cleanCode;
        }
      }

      const prevMasterCode = masterBranch.branch_code;
      masterBranch = await this.repo.updateBranch(masterBranch.id, {
        branch_code: targetCode,
        name: networkRecord.name || masterBranch.name,
        city: networkRecord.city || masterBranch.city,
        is_active: isActive,
      });

      if (this.assetStore) {
        await this.assetStore.syncBranchAssetMetadata({
          previousBranchCode: prevMasterCode,
          branch_code: masterBranch.branch_code,
          branch_name: masterBranch.name,
          city: masterBranch.city,
        });
      }
      return { masterBranch };
    }

    if (defaultCustomer) {
      masterBranch = await this.repo.createBranch({
        customer_id: defaultCustomer.id,
        branch_code: cleanCode,
        name: networkRecord.name || cleanCode,
        city: networkRecord.city || null,
        country: 'SA',
        is_active: isActive,
      });

      if (this.networkStore) {
        await this.networkStore.patchBranch(networkRecord.id, {
          custom_fields: {
            ...(networkRecord.custom_fields || {}),
            master_branch_id: masterBranch.id,
            linked_branch_code: masterBranch.branch_code,
          },
        });
      }

      if (this.assetStore) {
        await this.assetStore.ensureBranchAsset(
          masterBranch.branch_code,
          masterBranch.name,
          masterBranch.city
        );
      }
    } else if (this.assetStore) {
      await this.assetStore.syncBranchAssetMetadata({
        previousBranchCode: previousCode,
        branch_code: cleanCode,
        branch_name: networkRecord.name || cleanCode,
        city: networkRecord.city,
      });
    }

    return { masterBranch };
  }

  /**
   * Automatically repairs mismatched cities, missing cities (via branch name or Network fleet record),
   * and truncated "Al Mujtama Leading <N>" names across Monitoring, Network, and IT Assets.
   */
  public async reconcileBranchMetadata(): Promise<BranchMetadataReconcileSummary> {
    const branches = await this.repo.listBranches();
    const netSnapshot = this.networkStore ? await this.networkStore.getSnapshot() : null;
    const netByCode = new Map<string, BranchNetworkRecord>();

    if (netSnapshot) {
      for (const rec of netSnapshot.branches) {
        const code = rec.branch_code.trim().toUpperCase();
        if (code) netByCode.set(code, rec);
        const linked =
          typeof rec.custom_fields?.linked_branch_code === 'string'
            ? rec.custom_fields.linked_branch_code.trim().toUpperCase()
            : '';
        if (linked) netByCode.set(linked, rec);
      }
    }

    const fixes: BranchMetadataReconcileFix[] = [];
    let updatedBranches = 0;

    for (const branch of branches) {
      const issue = detectBranchMetadataIssue({ name: branch.name, city: branch.city });
      const normCurrentCity = normalizeCityName(branch.city);
      const reasons = issue ? [...issue.reasons] : [];

      let nextCity: string | null =
        issue?.suggestedCity ?? (normCurrentCity !== 'Unknown' ? normCurrentCity : null);

      if (!nextCity) {
        const matchingNet = netByCode.get(branch.branch_code.trim().toUpperCase());
        if (matchingNet) {
          const netCity = normalizeCityName(matchingNet.city);
          if (netCity !== 'Unknown') {
            nextCity = netCity;
            reasons.push(`Recovered city '${netCity}' from network fleet record`);
          }
        }
      }

      const nextName = (issue?.suggestedName ?? branch.name).trim();
      const cityChanged = nextCity !== null && nextCity !== (branch.city ? branch.city.trim() : null);
      const clearBadToken =
        nextCity === null && branch.city !== null && normalizeCityName(branch.city) === 'Unknown';
      const nameChanged = nextName !== branch.name;

      if (nameChanged || cityChanged || clearBadToken) {
        const previousBranch = { ...branch };
        const updated = await this.repo.updateBranch(branch.id, {
          ...(nameChanged ? { name: nextName } : {}),
          ...(cityChanged || clearBadToken ? { city: nextCity } : {}),
        });
        await this.syncOnBranchUpdated(previousBranch, updated);
        updatedBranches += 1;
        fixes.push({
          branch_code: branch.branch_code,
          oldName: branch.name,
          newName: updated.name,
          oldCity: branch.city ?? null,
          newCity: updated.city ?? null,
          reasons: reasons.length > 0 ? reasons : ['Normalized city casing'],
        });
      }
    }

    let networkRecordsUpdated = 0;
    if (this.networkStore && netSnapshot) {
      for (const rec of netSnapshot.branches) {
        const issue = detectBranchMetadataIssue({ name: rec.name, city: rec.city });
        const normCity = normalizeCityName(rec.city);
        const nextCity = issue?.suggestedCity ?? (normCity !== 'Unknown' ? normCity : rec.city);
        const nextName = (issue?.suggestedName ?? rec.name).trim();

        if (nextName !== rec.name || nextCity !== rec.city) {
          await this.networkStore.patchBranch(rec.id, {
            ...(nextName !== rec.name ? { name: nextName } : {}),
            ...(nextCity !== rec.city ? { city: nextCity } : {}),
          });
          networkRecordsUpdated += 1;
        }
      }
    }

    return {
      scanned: branches.length,
      updatedBranches,
      networkRecordsUpdated,
      fixes,
    };
  }

  /**
   * Reconciles all existing master branches in the Monitoring repository into
   * Branch Network & Branch IT Assets so every module shares one consistent roster.
   */
  public async syncAllMasterBranches(): Promise<{
    totalBranches: number;
    networkCreated: number;
    assetsCreated: number;
  }> {
    const branches = await this.repo.listBranches();
    let networkCreated = 0;
    let assetsCreated = 0;

    for (const branch of branches) {
      const res = await this.syncOnBranchCreated(branch);
      if (res.networkCreated) networkCreated += 1;
      if (res.assetsCreated) assetsCreated += 1;
    }

    return {
      totalBranches: branches.length,
      networkCreated,
      assetsCreated,
    };
  }
}
