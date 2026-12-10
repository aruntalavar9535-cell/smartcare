const pool = require('../config/db');

async function logAudit(reqOrConn, { user, action, resource, resourceId = null, details = null, ip = null }) {
  try {
    const actor = user || reqOrConn?.user || null;
    const ipAddress = ip || reqOrConn?.ip || reqOrConn?.headers?.['x-forwarded-for'] || null;
    const executor = typeof reqOrConn?.execute === 'function' ? reqOrConn : pool;
    const serialized = details && typeof details !== 'string' ? JSON.stringify(details) : details;
    await executor.execute(
      `INSERT INTO audit_logs (user_id, user_email, user_role, action, resource, resource_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        actor?.id || null,
        actor?.email || null,
        actor?.role || null,
        String(action),
        String(resource),
        resourceId !== null && resourceId !== undefined ? String(resourceId) : null,
        serialized || null,
        ipAddress ? String(ipAddress).slice(0, 64) : null
      ]
    );
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

module.exports = { logAudit };
