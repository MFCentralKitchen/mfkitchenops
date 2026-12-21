import { CK_FIRESTORE_BASE, encodeFirestoreValue, FirestoreValue } from './centralKitchenClient';

export interface AuditLogInput {
  user: string;
  userRole: string;
  action: string;
  module: string;
  entity: string;
  entityId: string;
  details: string;
  severity?: 'info' | 'warning' | 'critical';
  restaurant?: string;
}

export async function recordAuditLog(entry: AuditLogInput): Promise<void> {
  try {
    const payload = {
      timestamp: new Date().toISOString(),
      user: entry.user || 'System',
      userRole: entry.userRole || 'Admin',
      action: entry.action,
      module: entry.module,
      entity: entry.entity,
      entityId: entry.entityId,
      details: entry.details,
      severity: entry.severity ?? 'info',
      restaurant: entry.restaurant ?? 'All',
    };
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }
    await fetch(`${CK_FIRESTORE_BASE}/ck_audit_logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
  } catch {
    // Non-blocking audit log write
  }
}
