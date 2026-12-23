/**
 * Shared Validation & Sanitization Contracts
 *
 * Single source of truth used by both backend Express routes and frontend forms
 * so client validation and server enforcement always match identically.
 */

export const VALID_EQUIPMENT_CONDITIONS = ['working', 'faulty', 'scrap'] as const;
export type ValidEquipmentCondition = (typeof VALID_EQUIPMENT_CONDITIONS)[number];

export const VALID_DISPATCH_URGENCIES = ['routine', 'urgent', 'critical_pos_down'] as const;
export type ValidDispatchUrgency = (typeof VALID_DISPATCH_URGENCIES)[number];

export const VALID_AGENT_COMMAND_TYPES = [
  'restart_spooler',
  'run_speedtest',
  'collect_diagnostics',
] as const;
export type AgentCommandType = (typeof VALID_AGENT_COMMAND_TYPES)[number];

export const BRANCH_CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
export const DELIVERY_TOKEN_PATTERN = /^[a-f0-9]{24,64}$/i;

export function cleanText(value: unknown, maxLen = 255): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isValidBranchCode(code: unknown): boolean {
  return typeof code === 'string' && BRANCH_CODE_PATTERN.test(code.trim());
}

export function isValidDeliveryToken(token: unknown): boolean {
  return typeof token === 'string' && DELIVERY_TOKEN_PATTERN.test(token.trim());
}

export function isValidAgentCommandType(type: unknown): type is AgentCommandType {
  return (
    typeof type === 'string' &&
    (VALID_AGENT_COMMAND_TYPES as readonly string[]).includes(type)
  );
}

export function validateReceiverName(name: unknown): {
  valid: boolean;
  value: string;
  error?: string;
} {
  const cleaned = cleanText(name, 150);
  if (cleaned.length < 2) {
    return {
      valid: false,
      value: cleaned,
      error: 'Receiver full name is required (minimum 2 characters).',
    };
  }
  return { valid: true, value: cleaned };
}

export function validateEquipmentPayload(input: {
  name?: unknown;
  category?: unknown;
  condition?: unknown;
  serial_number?: unknown;
}): { valid: boolean; error?: string } {
  const name = cleanText(input.name, 200);
  if (!name) {
    return { valid: false, error: 'Equipment name is required and must be 1-200 characters.' };
  }
  if (input.category !== undefined && !cleanText(input.category, 80)) {
    return { valid: false, error: 'Category cannot be empty.' };
  }
  if (
    input.condition !== undefined &&
    !(VALID_EQUIPMENT_CONDITIONS as readonly string[]).includes(String(input.condition))
  ) {
    return { valid: false, error: 'Invalid equipment condition.' };
  }
  return { valid: true };
}
