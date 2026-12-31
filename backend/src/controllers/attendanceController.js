const attendanceService = require('../services/attendanceService');
const punchVerification = require('../services/punchVerificationService');
const { istDateOf } = require('../utils/istTime');

class AttendanceController {
  async getOverview(req, res, next) {
    try {
      const { date, department, search, shift } = req.query;
      const filters = { department, search, shift };
      const overview = await attendanceService.getOverview(req.user.organization_id, date || istDateOf(), filters);
      res.json({ success: true, data: overview });
    } catch (error) {
      next(error);
    }
  }

  async getRecords(req, res, next) {
    try {
      const filters = {
        date: req.query.date,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        department: req.query.department || req.query.departmentId, // align with service's filters.department key
        status: req.query.status,
        search: req.query.search,
        limit: req.query.limit || 50,
        offset: req.query.offset || 0
      };
      
      const result = await attendanceService.getRecords(req.user.organization_id, filters);
      res.json({ success: true, data: result.records, total: result.total });
    } catch (error) {
      next(error);
    }
  }

  async getEmployeeHistory(req, res, next) {
    try {
      const { id } = req.params;
      const today = istDateOf();
      const year = parseInt(req.query.year, 10) || Number(today.slice(0, 4));
      const month = parseInt(req.query.month, 10) || Number(today.slice(5, 7));
      const result = await attendanceService.getEmployeeAttendanceHistory(req.user.organization_id, id, year, month);
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async addManualRecord(req, res, next) {
    try {
      const result = await attendanceService.addManualRecord(req.user.organization_id, req.body);
      res.json({ success: true, message: result.message });
    } catch (error) {
      next(error);
    }
  }

  async getRegularizationRequests(req, res, next) {
    try {
      const canManage = (req.user.roles || []).some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'].includes(r))
        || (req.user.permissions || []).includes('attendance.manage');
      const filters = {
        status: req.query.status,
        // Employees only ever see their own requests.
        employeeId: canManage ? req.query.employeeId : (req.user.employee_id || 0)
      };
      const result = await attendanceService.getRegularizationRequests(req.user.organization_id, filters);
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async createRegularizationRequest(req, res, next) {
    try {
      const canManage = (req.user.roles || []).some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'].includes(r))
        || (req.user.permissions || []).includes('attendance.manage');
      const body = req.body || {};
      const data = {
        employeeId: canManage && (body.employeeId || body.employee_id) ? (body.employeeId || body.employee_id) : req.user.employee_id,
        attendanceDate: body.attendanceDate || body.attendance_date,
        requestType: body.requestType || body.request_type || 'missed_punch',
        reason: body.reason,
        checkInTime: body.checkInTime || body.check_in_time,
        checkOutTime: body.checkOutTime || body.check_out_time,
        requestedByUserId: req.user.id
      };
      if (!data.employeeId) return res.status(400).json({ success: false, message: 'No employee profile is linked to this login' });
      if (!data.attendanceDate || !data.reason) return res.status(400).json({ success: false, message: 'Date and reason are required' });
      const result = await attendanceService.createRegularizationRequest(req.user.organization_id, data);
      res.status(201).json({ success: true, message: result.message });
    } catch (error) {
      next(error);
    }
  }

  // An employee takes back their own request while it is still pending
  async cancelRegularizationRequest(req, res, next) {
    try {
      await attendanceService.cancelRegularizationRequest(req.user.organization_id, req.params.id, req.user.employee_id);
      res.json({ success: true, message: 'Request cancelled' });
    } catch (error) {
      next(error);
    }
  }

  async updateRegularizationRequest(req, res, next) {
    try {
      const { id } = req.params;
      const { status, rejectionReason } = req.body;
      const result = await attendanceService.updateRegularizationRequest(
        req.user.organization_id, 
        id, 
        status, 
        req.user.id, 
        rejectionReason
      );
      res.json({ success: true, message: result.message });
    } catch (error) {
      next(error);
    }
  }

  async getShifts(req, res, next) {
    try {
      const result = await attendanceService.getShifts(req.user.organization_id);
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async createShift(req, res, next) {
    try {
      const result = await attendanceService.createShift(req.user.organization_id, req.body);
      res.status(201).json({ success: true, message: result.message });
    } catch (error) {
      next(error);
    }
  }

  /** Punches of a day with GPS and selfie flags (managers: everyone; employees: their own). */
  async getPunches(req, res, next) {
    try {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : istDateOf(new Date());
      const data = await punchVerification.listPunches(req.user, { date, employeeId: req.query.employee_id });
      res.json({ success: true, data, date });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ success: false, message: error.message });
      next(error);
    }
  }

  async getPunchSelfie(req, res, next) {
    try {
      const file = await punchVerification.selfieFile(req.user, req.params.id);
      if (!file) return res.status(404).json({ success: false, message: 'Photo not found' });
      res.set('Cache-Control', 'private, max-age=86400');
      res.sendFile(file);
    } catch (error) { next(error); }
  }

  async getPunchPolicy(req, res, next) {
    try {
      res.json({ success: true, data: await punchVerification.getPolicy(req.user.organization_id) });
    } catch (error) { next(error); }
  }

  async updatePunchPolicy(req, res, next) {
    try {
      const data = await punchVerification.setPolicy(req.user.organization_id, req.body || {});
      res.json({ success: true, message: 'Punch rules saved', data });
    } catch (error) { next(error); }
  }
}

module.exports = new AttendanceController();
