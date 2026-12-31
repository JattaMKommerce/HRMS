const db = require('../config/db');
const notificationService = require('../services/notificationService');

/**
 * Company assets (laptops, phones, ...) and who holds them.
 * Column names in the table: name, category, serial_number. The API keeps the field names the
 * Assets screen uses (asset_name, asset_type, serial_no) by aliasing them here.
 * The screen sends the employee's id as `assigned_to_user_id`; it is stored as assigned_employee_id.
 */
const SELECT_ASSET = `
  SELECT a.id, a.organization_id, a.name AS asset_name, a.category AS asset_type, a.serial_number AS serial_no,
    a.asset_tag, a.condition_status, a.purchase_date, a.purchase_cost, a.vendor, a.warranty_expiry, a.notes,
    a.status, a.assigned_employee_id, a.assigned_date, a.created_at, a.updated_at,
    e.first_name AS assigned_first, e.last_name AS assigned_last, e.employee_code, d.name AS department_name
  FROM assets a
  LEFT JOIN employees e ON e.id = a.assigned_employee_id
  LEFT JOIN departments d ON d.id = e.department_id`;

const employeeIdFrom = (body) => body.assigned_employee_id ?? body.employee_id ?? body.assigned_to_user_id ?? body.user_id ?? null;

async function findEmployee(organizationId, employeeId) {
  if (!employeeId) return null;
  const [[emp]] = await db.query('SELECT id FROM employees WHERE id = ? AND organization_id = ?', [employeeId, organizationId]);
  return emp || null;
}

async function recordAssignment(organizationId, assetId, employeeId, assignedDate, userId, notes = null) {
  await db.query(
    `INSERT INTO asset_assignments (organization_id, asset_id, employee_id, assigned_date, assigned_by, notes)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [organizationId, assetId, employeeId, assignedDate || new Date(), userId, notes]
  );
}

class AssetController {
  async getAssets(req, res, next) {
    try {
      const { status, asset_type, search } = req.query;
      let query = `${SELECT_ASSET} WHERE a.organization_id = ?`;
      const params = [req.user.organization_id];
      if (status) { query += ' AND a.status = ?'; params.push(status); }
      if (asset_type) { query += ' AND a.category = ?'; params.push(asset_type); }
      if (search) {
        query += ' AND (a.name LIKE ? OR a.serial_number LIKE ? OR a.asset_tag LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      query += ' ORDER BY a.created_at DESC';
      const [rows] = await db.query(query, params);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async createAsset(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const b = req.body || {};
      if (!b.asset_name) return res.status(400).json({ success: false, message: 'Asset name is required' });
      const employee = await findEmployee(organizationId, employeeIdFrom(b));
      const status = employee ? 'Assigned' : (b.status && b.status !== 'Assigned' ? b.status : 'Available');
      const assignedDate = employee ? (b.assigned_date || new Date()) : null;

      const [result] = await db.query(
        `INSERT INTO assets (organization_id, name, category, serial_number, asset_tag, condition_status, purchase_date,
           purchase_cost, vendor, warranty_expiry, notes, status, assigned_employee_id, assigned_date, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [organizationId, b.asset_name, b.asset_type || 'Other', b.serial_no || null, b.asset_tag || null,
          b.condition_status || 'Good', b.purchase_date || null, b.purchase_cost || null, b.vendor || null,
          b.warranty_expiry || null, b.notes || null, status, employee ? employee.id : null, assignedDate, req.user.id]
      );

      if (employee) {
        await recordAssignment(organizationId, result.insertId, employee.id, assignedDate, req.user.id);
        await notificationService.notifyEmployee(employee.id, {
          title: `Asset assigned: ${b.asset_name}`,
          message: `"${b.asset_name}"${b.serial_no ? ` (serial ${b.serial_no})` : ''} has been assigned to you. Please keep it in good condition.`,
          type: 'asset_assigned',
          actionUrl: '/app/employee/profile'
        });
      }
      res.status(201).json({ success: true, message: 'Asset created', data: { id: result.insertId } });
    } catch (err) { next(err); }
  }

  async updateAsset(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const b = req.body || {};
      const [[asset]] = await db.query('SELECT id, name, assigned_employee_id FROM assets WHERE id = ? AND organization_id = ?', [id, organizationId]);
      if (!asset) return res.status(404).json({ success: false, message: 'Asset not found' });

      // Only the fields that were sent change; a blank optional field is cleared.
      const columns = {
        asset_name: 'name', asset_type: 'category', condition_status: 'condition_status', status: 'status',
        serial_no: 'serial_number', asset_tag: 'asset_tag', purchase_date: 'purchase_date', purchase_cost: 'purchase_cost',
        vendor: 'vendor', warranty_expiry: 'warranty_expiry', notes: 'notes'
      };
      const required = ['asset_name', 'asset_type', 'condition_status', 'status'];
      const changes = Object.keys(columns)
        .filter(k => b[k] !== undefined && !(required.includes(k) && !b[k]))
        .map(k => [columns[k], b[k] === '' ? null : b[k]]);
      if (changes.length) {
        await db.query(
          `UPDATE assets SET ${changes.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ? AND organization_id = ?`,
          [...changes.map(([, v]) => v), id, organizationId]
        );
      }

      // Hand-over to a different employee from the edit form.
      const requested = employeeIdFrom(b);
      if (requested && Number(requested) !== asset.assigned_employee_id) {
        return this._assign(req, res, next, Number(requested));
      }
      res.json({ success: true, message: 'Asset updated' });
    } catch (err) { next(err); }
  }

  async assignAsset(req, res, next) {
    return this._assign(req, res, next, employeeIdFrom(req.body || {}));
  }

  async _assign(req, res, next, employeeId) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const [[asset]] = await db.query('SELECT id, name, assigned_employee_id FROM assets WHERE id = ? AND organization_id = ?', [id, organizationId]);
      if (!asset) return res.status(404).json({ success: false, message: 'Asset not found' });
      const employee = await findEmployee(organizationId, employeeId);
      if (!employee) return res.status(400).json({ success: false, message: 'Choose an employee to assign this asset to' });

      const assignedDate = req.body?.assigned_date || new Date();
      if (asset.assigned_employee_id) {
        await db.query('UPDATE asset_assignments SET return_date = ? WHERE asset_id = ? AND return_date IS NULL', [new Date(), id]);
      }
      await db.query(
        "UPDATE assets SET assigned_employee_id = ?, status = 'Assigned', assigned_date = ? WHERE id = ? AND organization_id = ?",
        [employee.id, assignedDate, id, organizationId]
      );
      await recordAssignment(organizationId, id, employee.id, assignedDate, req.user.id, req.body?.notes || null);
      await notificationService.notifyEmployee(employee.id, {
        title: `Asset assigned: ${asset.name}`,
        message: `"${asset.name}" has been assigned to you. Please keep it in good condition.`,
        type: 'asset_assigned',
        actionUrl: '/app/employee/profile'
      });
      res.json({ success: true, message: 'Asset assigned' });
    } catch (err) { next(err); }
  }

  async returnAsset(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const { condition_status, return_date, notes } = req.body || {};
      const [[asset]] = await db.query('SELECT id, name, assigned_employee_id FROM assets WHERE id = ? AND organization_id = ?', [id, organizationId]);
      if (!asset) return res.status(404).json({ success: false, message: 'Asset not found' });

      await db.query(
        `UPDATE assets SET assigned_employee_id = NULL, assigned_date = NULL, status = 'Available',
           condition_status = COALESCE(?, condition_status)
         WHERE id = ? AND organization_id = ?`,
        [condition_status || null, id, organizationId]
      );
      await db.query(
        `UPDATE asset_assignments SET return_date = ?, condition_at_return = COALESCE(?, condition_at_return), notes = COALESCE(?, notes)
         WHERE asset_id = ? AND return_date IS NULL`,
        [return_date || new Date(), condition_status || null, notes || null, id]
      );
      if (asset.assigned_employee_id) {
        await notificationService.notifyEmployee(asset.assigned_employee_id, {
          title: `Asset returned: ${asset.name}`,
          message: `"${asset.name}" has been marked as returned. Thank you.`,
          type: 'asset_returned',
          actionUrl: '/app/employee/profile'
        });
      }
      res.json({ success: true, message: 'Asset returned' });
    } catch (err) { next(err); }
  }

  async deleteAsset(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const [result] = await db.query('DELETE FROM assets WHERE id = ? AND organization_id = ?', [id, organizationId]);
      if (result.affectedRows) await db.query('DELETE FROM asset_assignments WHERE asset_id = ? AND organization_id = ?', [id, organizationId]);
      res.json({ success: true, message: 'Asset deleted' });
    } catch (err) { next(err); }
  }

  async getAssetStats(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [[stats]] = await db.query(
        `SELECT COUNT(*) AS total,
           COALESCE(SUM(status = 'Assigned'), 0) AS assigned,
           COALESCE(SUM(status = 'Available'), 0) AS available,
           COALESCE(SUM(status IN ('Damaged', 'Lost', 'Under Maintenance')), 0) AS issues
         FROM assets WHERE organization_id = ?`,
        [organizationId]
      );
      const [byType] = await db.query(
        'SELECT category AS asset_type, COUNT(*) AS count FROM assets WHERE organization_id = ? GROUP BY category',
        [organizationId]
      );
      res.json({ success: true, data: { ...stats, byType } });
    } catch (err) { next(err); }
  }

  async getAssetHistory(req, res, next) {
    try {
      const [history] = await db.query(
        `SELECT aa.*, e.first_name, e.last_name, e.employee_code
           FROM asset_assignments aa
           LEFT JOIN employees e ON e.id = aa.employee_id
          WHERE aa.asset_id = ? AND aa.organization_id = ?
          ORDER BY aa.assigned_date DESC, aa.id DESC`,
        [req.params.id, req.user.organization_id]
      );
      res.json({ success: true, data: history });
    } catch (err) { next(err); }
  }
}

const controller = new AssetController();
// Bind so `this._assign` works when Express calls the methods unbound.
for (const key of Object.getOwnPropertyNames(AssetController.prototype)) {
  if (key !== 'constructor') controller[key] = controller[key].bind(controller);
}
module.exports = controller;
