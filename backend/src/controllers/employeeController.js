const employeeService = require('../services/employeeService');
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');

function isValidIndianMobile(phone) {
  if (!phone || typeof phone !== 'string') return false;
  // Clean whitespace, hyphens, parentheses, and leading +91, 91, or 0
  const cleaned = phone.trim().replace(/[\s\-\(\)]/g, '').replace(/^(\+91|91|0)/, '');
  return /^[6-9]\d{9}$/.test(cleaned);
}

class EmployeeController {
  // ─── Batch Employee Creation ──────────────────────────────────────────────
  async createEmployeesBatch(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { employees } = req.body;

      if (!Array.isArray(employees) || employees.length === 0) {
        return res.status(400).json({ success: false, message: 'employees array is required and must not be empty' });
      }

      if (employees.length > 50) {
        return res.status(400).json({ success: false, message: 'Maximum 50 employees per batch' });
      }

      const results = [];
      const errors = [];

      for (let i = 0; i < employees.length; i++) {
        const emp = employees[i];
        try {
          // Validate required fields per employee
          if (!emp.first_name || !emp.last_name || !emp.email || !emp.joining_date) {
            errors.push({ index: i, name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || `Employee ${i+1}`, error: 'Missing required fields (first_name, last_name, email, joining_date)' });
            continue;
          }
          // Strict phone validation
          if (emp.phone !== undefined && emp.phone !== null && String(emp.phone).trim() !== '') {
            if (!isValidIndianMobile(String(emp.phone))) {
              errors.push({ index: i, name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || `Employee ${i+1}`, email: emp.email, error: 'Please enter a valid 10-digit Indian mobile number.' });
              continue;
            }
          }
          emp.terms_accepted = true;
          const result = await employeeService.createEmployee(organizationId, emp);
          results.push({
            index: i,
            success: true,
            name: `${emp.first_name} ${emp.last_name}`,
            employee_code: result.employee_code,
            email: emp.email,
            email_status: result.email_status || 'SAVED'
          });
        } catch (err) {
          errors.push({
            index: i,
            name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || `Employee ${i+1}`,
            email: emp.email,
            error: err.message
          });
        }
      }

      const successCount = results.length;
      const failCount = errors.length;

      return res.status(201).json({
        success: true,
        message: `Batch complete: ${successCount} onboarded successfully${failCount > 0 ? `, ${failCount} failed` : ''}.`,
        data: {
          created: results,
          errors,
          summary: {
            total: employees.length,
            success: successCount,
            failed: failCount
          }
        }
      });
    } catch (error) {
      next(error);
    }
  }

  async getEmployees(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const filters = req.query;
      
      const result = await employeeService.getEmployees(organizationId, filters);
      
      res.status(200).json({
        success: true,
        message: 'Employees retrieved successfully',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getEmployeeById(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const employeeId = req.params.id;
      
      const result = await employeeService.getEmployeeById(organizationId, employeeId);
      
      res.status(200).json({
        success: true,
        message: 'Employee retrieved successfully',
        data: result
      });
    } catch (error) {
      if (error.message === 'Employee not found') {
        return res.status(404).json({ success: false, message: error.message });
      }
      next(error);
    }
  }

  async createEmployee(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const employeeData = req.body;

      // Basic required field validation (employee_code is optional as backend auto-generates if omitted)
      if (!employeeData.first_name || !employeeData.last_name || !employeeData.email || !employeeData.joining_date) {
        return res.status(400).json({ success: false, message: 'First name, last name, official email, and joining date are required' });
      }

      // Check for whitespace only
      if (employeeData.first_name.trim() === '' || employeeData.last_name.trim() === '' || employeeData.email.trim() === '') {
        return res.status(400).json({ success: false, message: 'Name and email cannot be empty' });
      }

      // A password typed by HR is the one the employee signs in with, so keep it usable.
      const typedPassword = String(employeeData.temporary_password || '').trim();
      if (typedPassword && typedPassword.length < 6) {
        return res.status(400).json({ success: false, message: 'Temporary password must be at least 6 characters (or leave it blank to auto-generate).' });
      }

      // Validate Indian mobile number if provided
      if (employeeData.phone !== undefined && employeeData.phone !== null && String(employeeData.phone).trim() !== '') {
        if (!isValidIndianMobile(String(employeeData.phone))) {
          return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number.' });
        }
      }
      if (employeeData.emergency_contact_phone !== undefined && employeeData.emergency_contact_phone !== null && String(employeeData.emergency_contact_phone).trim() !== '') {
        if (!isValidIndianMobile(String(employeeData.emergency_contact_phone))) {
          return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number for Emergency Contact 1.' });
        }
      }
      if (employeeData.emergency_contact_2_phone !== undefined && employeeData.emergency_contact_2_phone !== null && String(employeeData.emergency_contact_2_phone).trim() !== '') {
        if (!isValidIndianMobile(String(employeeData.emergency_contact_2_phone))) {
          return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number for Emergency Contact 2.' });
        }
      }

      // Check terms and conditions (default to true for HR/Admin onboarding creations if omitted)
      if (employeeData.terms_accepted === undefined || employeeData.terms_accepted === null) {
        employeeData.terms_accepted = true;
      }

      const result = await employeeService.createEmployee(organizationId, employeeData);
      
      // Log activity and notify employee
      try {
        const activityLogService = require('../services/activityLogService');
        const notificationService = require('../services/notificationService');
        const actorName = `${req.user?.first_name || 'Admin'} ${req.user?.last_name || ''}`.trim();
        await activityLogService.logActivity({
          organizationId,
          userId: result.user_id,
          actorId: req.user?.id,
          actorName,
          action: 'EMPLOYEE_CREATED',
          entityType: 'employee',
          entityId: result.employee_id,
          details: { name: `${employeeData.first_name} ${employeeData.last_name}`, employee_code: result.employee_code }
        });
        if (result.employee_id) {
          await notificationService.notifyEmployee(result.employee_id, {
            title: 'Welcome to the team',
            message: `We are delighted to have you with us. Your employee profile has been created with employee code ${result.employee_code}. Please take a moment to review your profile and complete any pending onboarding details.`,
            type: 'onboarding',
            actionUrl: '/app/employee/profile'
          });
        }
      } catch (logErr) {
        console.warn('[EmployeeController] Log/notification warning:', logErr.message);
      }

      const message = result.is_updated
        ? 'Employee profile and onboarding credentials saved successfully!'
        : (result.email_status === 'SENT'
          ? 'Employee created successfully and onboarding invitation sent.'
          : result.email_status === 'SAVED_NO_EMAIL'
          ? 'Employee created and saved successfully.'
          : 'Employee created successfully. Email delivery was not completed, but invitation link is available.');

      res.status(201).json({
        success: true,
        message,
        data: result
      });
    } catch (error) {
      if (error.message.includes('already exists')) {
        return res.status(409).json({ success: false, message: error.message });
      }
      next(error);
    }
  }

  async getLoginPassword(req, res, next) {
    try {
      const db = require('../config/db');
      const passwordVault = require('../services/passwordVault');
      const [[emp]] = await db.query(
        `SELECT e.id, e.user_id, e.first_name, e.last_name, e.employee_code,
                (SELECT GROUP_CONCAT(r.name) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = e.user_id) AS roles
         FROM employees e WHERE e.id = ? AND e.organization_id = ?`,
        [req.params.id, req.user.organization_id]
      );
      if (!emp) return res.status(404).json({ success: false, message: 'Employee not found' });
      if (!emp.user_id) return res.json({ success: true, data: { has_account: false } });

      // HR cannot read an admin's password, and an organisation admin cannot read a platform admin's.
      const theirRoles = String(emp.roles || '').split(',');
      const mine = req.user.roles || [];
      const rank = (roles) => (roles.includes('SUPER_ADMIN') ? 3 : roles.includes('ORG_ADMIN') ? 2 : roles.includes('HR_ADMIN') ? 1 : 0);
      if (emp.user_id !== req.user.id && rank(theirRoles) >= rank(mine)) {
        return res.status(403).json({ success: false, message: 'You cannot view the password of an administrator at your level or above.' });
      }

      const info = await passwordVault.lookup(emp.user_id);
      try {
        const activityLogService = require('../services/activityLogService');
        const [[viewer]] = await db.query('SELECT first_name, last_name, email FROM users WHERE id = ?', [req.user.id]);
        await activityLogService.logActivity({
          organizationId: req.user.organization_id,
          userId: req.user.id,
          actorId: req.user.id,
          actorName: viewer ? (`${viewer.first_name || ''} ${viewer.last_name || ''}`.trim() || viewer.email) : undefined,
          action: 'PASSWORD_VIEWED',
          entityType: 'employee',
          entityId: emp.id,
          details: { employee_code: emp.employee_code }
        });
      } catch (logErr) {
        console.warn('[EmployeeController] could not log password view:', logErr.message);
      }

      res.json({
        success: true,
        data: {
          has_account: true,
          password: info ? info.password : null,
          is_temporary: info ? info.is_temporary : false,
          changed_by_employee_at: info ? info.changed_by_employee_at : null,
          set_at: info ? info.set_at : null
        }
      });
    } catch (error) {
      next(error);
    }
  }

  async resendInvitation(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const employeeId = req.params.id;

      const result = await employeeService.resendInvitation(organizationId, employeeId);

      res.status(200).json({
        success: true,
        message: result.email_status === 'SENT'
          ? 'Onboarding invitation email resent successfully.'
          : 'New activation link generated, but email delivery was not completed.',
        data: result
      });
    } catch (error) {
      if (error.message.includes('not found')) {
        return res.status(404).json({ success: false, message: error.message });
      }
      if (error.message.includes('already active')) {
        return res.status(400).json({ success: false, message: error.message });
      }
      next(error);
    }
  }

  async updateEmployee(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const employeeId = req.params.id;
      const employeeData = req.body;
      
      // Validate Indian mobile number if provided
      if (employeeData.phone !== undefined && employeeData.phone !== null && String(employeeData.phone).trim() !== '') {
        if (!isValidIndianMobile(String(employeeData.phone))) {
          return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number.' });
        }
      }
      if (employeeData.emergency_contact_phone !== undefined && employeeData.emergency_contact_phone !== null && String(employeeData.emergency_contact_phone).trim() !== '') {
        if (!isValidIndianMobile(String(employeeData.emergency_contact_phone))) {
          return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number for Emergency Contact 1.' });
        }
      }
      if (employeeData.emergency_contact_2_phone !== undefined && employeeData.emergency_contact_2_phone !== null && String(employeeData.emergency_contact_2_phone).trim() !== '') {
        if (!isValidIndianMobile(String(employeeData.emergency_contact_2_phone))) {
          return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number for Emergency Contact 2.' });
        }
      }

      const result = await employeeService.updateEmployee(organizationId, employeeId, employeeData);
      
      // Log activity and notify employee
      try {
        const activityLogService = require('../services/activityLogService');
        const notificationService = require('../services/notificationService');
        const actorName = `${req.user?.first_name || 'Admin'} ${req.user?.last_name || ''}`.trim();
        await activityLogService.logActivity({
          organizationId,
          userId: result?.user_id,
          actorId: req.user?.id,
          actorName,
          action: 'EMPLOYEE_UPDATED',
          entityType: 'employee',
          entityId: employeeId,
          details: { fields: Object.keys(employeeData).filter(k => employeeData[k] !== undefined) }
        });
        await notificationService.notifyEmployee(employeeId, {
          title: 'Your employee record was updated',
          message: 'HR has updated the details in your employee record. You can review them under My Profile. Please contact HR if anything looks incorrect.',
          type: 'profile_updated',
          actionUrl: '/app/employee/profile'
        });
      } catch (logErr) {
        console.warn('[EmployeeController] Log/notification warning:', logErr.message);
      }

      res.status(200).json({
        success: true,
        message: 'Employee updated successfully',
        data: result
      });
    } catch (error) {
      if (error.message === 'Employee not found') {
        return res.status(404).json({ success: false, message: error.message });
      }
      if (error.message.includes('already exists')) {
        return res.status(409).json({ success: false, message: error.message });
      }
      next(error);
    }
  }

  async updateEmployeeStatus(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const employeeId = req.params.id;
      const { status } = req.body;
      const changedBy = req.user.id;

      if (!status) {
        return res.status(400).json({ success: false, message: 'Status is required' });
      }
      
      const result = await employeeService.updateEmployeeStatus(organizationId, employeeId, status, changedBy);
      
      try {
        const activityLogService = require('../services/activityLogService');
        const actorName = `${req.user?.first_name || 'Admin'} ${req.user?.last_name || ''}`.trim();
        await activityLogService.logActivity({
          organizationId,
          actorId: req.user?.id,
          actorName,
          action: `EMPLOYEE_STATUS_${String(status).toUpperCase()}`,
          entityType: 'employee',
          entityId: employeeId,
          details: { status }
        });
        // The employee is notified by employeeService.updateEmployeeStatus.
      } catch (logErr) {
        console.warn('[EmployeeController] Log/notification warning:', logErr.message);
      }

      res.status(200).json({
        success: true,
        message: 'Employee status updated successfully',
        data: result
      });
    } catch (error) {
      if (error.message === 'Employee not found') {
        return res.status(404).json({ success: false, message: error.message });
      }
      next(error);
    }
  }

  async getLookups(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const result = await employeeService.getLookups(organizationId);
      
      res.status(200).json({
        success: true,
        message: 'Lookups retrieved successfully',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async createDepartment(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { name, description } = req.body;
      const result = await employeeService.createDepartment(organizationId, { name, description });
      res.status(201).json({
        success: true,
        message: 'Department created successfully',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async createDesignation(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const { name, description, level } = req.body;
      const result = await employeeService.createDesignation(organizationId, { name, description, level });
      res.status(201).json({
        success: true,
        message: 'Designation created successfully',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async uploadPhoto(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No photo provided or invalid format' });
      }
      
      // Store relative path
      const fileUrl = `/uploads/photos/${req.file.filename}`;
      
      res.status(200).json({
        success: true,
        message: 'Photo uploaded successfully',
        data: { file_url: fileUrl }
      });
    } catch (error) {
      next(error);
    }
  }

  async uploadDocument(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No document provided or invalid format' });
      }
      
      const fileUrl = `/uploads/documents/${req.file.filename}`;
      
      res.status(200).json({
        success: true,
        message: 'Document uploaded successfully',
        data: { 
          file_url: fileUrl,
          original_name: req.file.originalname
        }
      });
    } catch (error) {
      next(error);
    }
  }

  async uploadResume(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No resume provided or invalid format' });
      }
      
      const fileUrl = `/uploads/documents/${req.file.filename}`;
      
      res.status(200).json({
        success: true,
        message: 'Resume uploaded successfully',
        data: { file_url: fileUrl }
      });
    } catch (error) {
      next(error);
    }
  }

  async getEmployeeIdCard(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const employeeId = req.params.id;
      const employee = await employeeService.getEmployeeById(organizationId, employeeId);
      const { uploadPathFromUrl } = require('../config/paths');

      const first = String(employee.first_name || '').trim();
      const last = String(employee.last_name || '').trim();
      const fullName = `${first} ${last}`.trim() || 'Employee';
      const initials = ((first[0] || '') + (last[0] || '')).toUpperCase() || '?';
      const jd = employee.joining_date;
      const joined = jd ? (jd instanceof Date ? jd.toISOString() : String(jd)).slice(0, 10) : 'N/A';
      const photoPath = employee.profile_image_url ? uploadPathFromUrl(employee.profile_image_url) : null;

      // Draw the whole card into memory first, then send it: an error half-way can never leave a
      // half-written response behind (which used to crash the server).
      const pdf = await new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: [250, 400], margin: 0 });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
        try {
          doc.rect(0, 0, 250, 400).fill('#ffffff');
          doc.rect(0, 0, 250, 50).fill('#4f46e5');
          doc.fillColor('#ffffff').fontSize(14).font('Helvetica-Bold')
             .text('EMPLOYEE ID CARD', 0, 18, { align: 'center', width: 250 });

          const photoW = 100, photoH = 125, photoX = (250 - photoW) / 2, photoY = 70;
          doc.rect(photoX - 2, photoY - 2, photoW + 4, photoH + 4).fill('#e5e7eb');
          doc.rect(photoX, photoY, photoW, photoH).fill('#ffffff');

          let drewPhoto = false;
          if (photoPath && fs.existsSync(photoPath)) {
            try {
              doc.image(photoPath, photoX, photoY, { fit: [photoW, photoH], align: 'center', valign: 'center' });
              drewPhoto = true;
            } catch (imgError) {
              console.warn('ID card: could not draw photo:', imgError.message); // e.g. HEIC/WEBP
            }
          }
          if (!drewPhoto) {
            doc.fillColor('#9ca3af').fontSize(28).font('Helvetica-Bold')
               .text(initials, photoX, photoY + 40, { width: photoW, align: 'center' });
          }

          doc.fillColor('#1f2937').fontSize(16).font('Helvetica-Bold')
             .text(fullName, 0, 210, { align: 'center', width: 250 });
          doc.fillColor('#6b7280').fontSize(11).font('Helvetica')
             .text(`${employee.designation_name || 'Employee'}`, 0, 230, { align: 'center', width: 250 });
          doc.moveTo(40, 260).lineTo(210, 260).strokeColor('#e5e7eb').lineWidth(1).stroke();

          const startX = 40, valX = 110;
          doc.fontSize(10).fillColor('#4b5563');
          doc.font('Helvetica').text('ID No:', startX, 280, { lineBreak: false });
          doc.font('Helvetica-Bold').fillColor('#1f2937').text(`${employee.employee_code || ''}`, valX, 280, { lineBreak: false });
          doc.font('Helvetica').fillColor('#4b5563').text('Department:', startX, 305, { lineBreak: false });
          doc.font('Helvetica-Bold').fillColor('#1f2937').text(`${employee.department_name || 'N/A'}`, valX, 305, { lineBreak: false });
          doc.font('Helvetica').fillColor('#4b5563').text('Joined:', startX, 330, { lineBreak: false });
          doc.font('Helvetica-Bold').fillColor('#1f2937').text(joined, valX, 330, { lineBreak: false });

          doc.rect(0, 380, 250, 20).fill('#4f46e5');
          doc.fillColor('#ffffff').fontSize(10).font('Helvetica-Bold')
             .text(employee.organization_name ? employee.organization_name.toUpperCase() : 'COMPANY', 0, 386, { align: 'center', width: 250 });
          doc.end();
        } catch (drawError) {
          reject(drawError);
        }
      });

      const safeCode = String(employee.employee_code || employeeId).replace(/[^\w.-]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="IDCard_${safeCode}.pdf"`);
      return res.send(pdf);
    } catch (error) {
      console.error('ID Card generation error:', error);
      if (error.message === 'Employee not found') {
        return res.status(404).json({ success: false, message: error.message });
      }
      if (!res.headersSent) {
        return res.status(500).json({ success: false, message: 'Failed to generate ID card' });
      }
      next(error);
    }
  }

  async deleteEmployee(req, res, next) {
    try {
      const organizationId = req.user.organization_id;
      const employeeId = req.params.id;

      const result = await employeeService.deleteEmployee(organizationId, employeeId);
      res.status(200).json({
        success: true,
        message: result.message || 'Employee deleted successfully',
        data: result
      });
    } catch (error) {
      if (error.message === 'Employee not found') {
        return res.status(404).json({ success: false, message: error.message });
      }
      next(error);
    }
  }


  async confirmProbation(req, res, next) {
    try {
      const out = await require('../services/probationService').confirm(req.user.organization_id, req.params.id, req.user.id);
      res.json({ success: true, ...out });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message });
      next(err);
    }
  }

  async extendProbation(req, res, next) {
    try {
      const out = await require('../services/probationService').extend(req.user.organization_id, req.params.id, req.body?.months);
      res.json({ success: true, ...out });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message });
      next(err);
    }
  }
}

module.exports = new EmployeeController();
