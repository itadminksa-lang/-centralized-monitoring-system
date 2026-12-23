/**
 * Customer & Branch Management Administration Types
 */

export interface AdminCustomer {
  id: string;
  name: string;
  code: string;
  status: 'active' | 'inactive' | 'suspended';
  created_at: string;
  updated_at: string;
  branches_count?: number;
}

export interface AdminBranch {
  id: string;
  customer_id: string;
  branch_code: string;
  name: string;
  city?: string | null;
  country?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateCustomerPayload {
  name: string;
  code: string;
  status?: 'active' | 'inactive' | 'suspended';
}

export interface UpdateCustomerPayload {
  name?: string;
  code?: string;
  status?: 'active' | 'inactive' | 'suspended';
}

export interface CreateBranchPayload {
  branch_code: string;
  name: string;
  city?: string;
  country?: string;
  is_active?: boolean;
  router_model?: string;
  operator?: string;
  sim_number?: string;
  address?: string;
  district?: string;
}

export interface UpdateBranchPayload {
  branch_code?: string;
  name?: string;
  city?: string;
  country?: string;
  is_active?: boolean;
}

export interface AdminAuthStatus {
  requires_auth: boolean;
}
