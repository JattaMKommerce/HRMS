const db = require('../config/db');

class SettingsController {
  async getSettings(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [org] = await db.query(`
        SELECT o.id, o.name, o.industry, o.size, o.website, o.logo_url, o.address, o.is_pf_enabled,
          os.settings_data, os.working_days_per_week, os.working_hours_per_day,
          os.default_currency, os.financial_year_start, os.timezone, os.is_pf_enabled as os_pf_enabled
        FROM organizations o
        LEFT JOIN organization_settings os ON o.id = os.organization_id
        WHERE o.id = ?
      `, [organizationId]);

      if (!org.length) return res.status(404).json({ success: false, message: 'Organization not found' });

      let settingsData = {};
      if (org[0].settings_data) {
        try { settingsData = JSON.parse(org[0].settings_data); } catch (e) {}
      }
      // Mail server details are for the people who manage settings only.
      const isAdmin = (req.user.roles || []).some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'].includes(r));
      if (!isAdmin) {
        for (const k of Object.keys(settingsData)) if (/^smtp_/i.test(k)) delete settingsData[k];
      }

      const isPfEnabled = org[0].is_pf_enabled !== null && org[0].is_pf_enabled !== undefined
        ? (Boolean(org[0].is_pf_enabled) && org[0].is_pf_enabled !== 0 ? 1 : 0)
        : (settingsData.is_pf_enabled !== undefined ? (settingsData.is_pf_enabled ? 1 : 0) : 1);

      res.json({
        success: true,
        data: {
          ...org[0],
          is_pf_enabled: isPfEnabled,
          settings_data: {
            ...settingsData,
            is_pf_enabled: isPfEnabled
          }
        }
      });
    } catch (err) { next(err); }
  }

  async updateSettings(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const {
        name, industry, size, website, address,
        working_days_per_week, working_hours_per_day,
        default_currency, financial_year_start, timezone,
        payroll_cycle, pay_date, pf_percentage, esic_percentage,
        professional_tax, overtime_multiplier, late_deduction_after_minutes,
        smtp_host, smtp_port, smtp_user, smtp_from_name,
        is_pf_enabled
      } = req.body;

      const pfFlag = is_pf_enabled !== undefined ? (is_pf_enabled ? 1 : 0) : null;

      // Update org basics
      await db.query(`
        UPDATE organizations SET
          name = COALESCE(?, name),
          industry = COALESCE(?, industry),
          size = COALESCE(?, size),
          website = COALESCE(?, website),
          address = COALESCE(?, address),
          is_pf_enabled = COALESCE(?, is_pf_enabled)
        WHERE id = ?
      `, [name || null, industry || null, size || null, website || null, address || null, pfFlag, organizationId]);

      // Build extra settings object
      const settingsData = JSON.stringify({
        payroll_cycle: payroll_cycle || 'monthly',
        pay_date: pay_date || 1,
        pf_percentage: pf_percentage || 12,
        esic_percentage: esic_percentage || 0.75,
        professional_tax: professional_tax || 200,
        overtime_multiplier: overtime_multiplier || 1.5,
        late_deduction_after_minutes: late_deduction_after_minutes || 15,
        smtp_host: smtp_host || null,
        smtp_port: smtp_port || null,
        smtp_user: smtp_user || null,
        smtp_from_name: smtp_from_name || null,
        is_pf_enabled: pfFlag !== null ? pfFlag : 1
      });

      // Upsert organization_settings
      await db.query(`
        INSERT INTO organization_settings
          (organization_id, working_days_per_week, working_hours_per_day,
           default_currency, financial_year_start, timezone, is_pf_enabled, settings_data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          working_days_per_week = COALESCE(VALUES(working_days_per_week), working_days_per_week),
          working_hours_per_day = COALESCE(VALUES(working_hours_per_day), working_hours_per_day),
          default_currency = COALESCE(VALUES(default_currency), default_currency),
          financial_year_start = COALESCE(VALUES(financial_year_start), financial_year_start),
          timezone = COALESCE(VALUES(timezone), timezone),
          is_pf_enabled = COALESCE(VALUES(is_pf_enabled), is_pf_enabled),
          settings_data = VALUES(settings_data)
      `, [organizationId, working_days_per_week || null, working_hours_per_day || null,
          default_currency || 'INR', financial_year_start || 'April', timezone || 'Asia/Kolkata', pfFlag, settingsData]);

      res.json({ success: true, message: 'Settings updated successfully' });
    } catch (err) { next(err); }
  }

  async getDepartments(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [rows] = await db.query(`
        SELECT d.*, COUNT(e.id) as employee_count
        FROM departments d
        LEFT JOIN employees e ON e.department_id = d.id
        WHERE d.organization_id = ?
        GROUP BY d.id
        ORDER BY d.name
      `, [organizationId]);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async getDesignations(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const [rows] = await db.query(`
        SELECT deg.*, COUNT(e.id) as employee_count
        FROM designations deg
        LEFT JOIN employees e ON e.designation_id = deg.id AND e.deleted_at IS NULL
        WHERE deg.organization_id = ? AND deg.deleted_at IS NULL
        GROUP BY deg.id
        ORDER BY deg.name
      `, [organizationId]);
      res.json({ success: true, data: rows });
    } catch (err) { next(err); }
  }

  async deleteDepartment(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      const [empCheck] = await db.query(`SELECT COUNT(*) as cnt FROM employees WHERE department_id = ?`, [id]);
      if (empCheck[0].cnt > 0) {
        return res.status(400).json({ success: false, message: 'Cannot delete department with existing employees. Reassign employees first.' });
      }
      await db.query(`DELETE FROM departments WHERE id = ? AND organization_id = ?`, [id, organizationId]);
      res.json({ success: true, message: 'Department deleted' });
    } catch (err) { next(err); }
  }

  async deleteDesignation(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { id } = req.params;
      await db.query(`DELETE FROM designations WHERE id = ? AND organization_id = ?`, [id, organizationId]);
      res.json({ success: true, message: 'Designation deleted' });
    } catch (err) { next(err); }
  }
}

module.exports = new SettingsController();
