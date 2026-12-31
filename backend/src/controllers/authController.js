const authService = require('../services/authService');
const otpService = require('../services/otpService');

class AuthController {
  async login(req, res, next) {
    try {
      const identifier = req.body.email || req.body.employee_id || req.body.identifier;
      const { password } = req.body;

      if (!identifier || !password) {
        return res.status(400).json({ success: false, message: 'Email/Employee ID and password are required' });
      }

      const ipAddress = req.ip || req.connection.remoteAddress;
      const userAgent = req.headers['user-agent'];

      const result = await authService.login(identifier, password, ipAddress, userAgent);

      res.status(200).json({
        success: true,
        message: 'Login successful',
        data: result
      });
    } catch (error) {
      console.error('[AuthController Login Error]:', error);
      if (
        error.message.includes('Invalid') || 
        error.message.includes('not active') || 
        error.message.includes('suspended') || 
        error.message.includes('cancelled') || 
        error.message.includes('activated') ||
        error.message.includes('required')
      ) {
         return res.status(401).json({ success: false, message: error.message });
      }
      return res.status(500).json({ success: false, message: error.message || 'Login failed. Please check server logs.' });
    }
  }

  /** Phone / Employee ID / email -> one-time code sent by SMS or email. */
  async requestOtp(req, res, next) {
    try {
      const identifier = req.body?.identifier || req.body?.phone;
      if (!identifier) return res.status(400).json({ success: false, message: 'Enter your mobile number or Employee ID' });
      const data = await otpService.request(identifier, req.ip);
      const where = data.sent_to.map(s => `${s.channel === 'sms' ? 'SMS' : 'email'} ${s.to}`).join(', ');
      res.json({ success: true, message: where ? `Code sent by ${where}` : 'Development mode: code shown on screen', data });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, retry_after: err.retry_after });
      next(err);
    }
  }

  async verifyOtp(req, res, next) {
    try {
      const result = await otpService.verify(req.body?.challenge, req.body?.code, req.ip, req.headers['user-agent']);
      res.json({ success: true, message: 'Login successful', data: result });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message });
      next(err);
    }
  }

  async refresh(req, res, next) {
    try {
      const { refreshToken } = req.body;
      
      if (!refreshToken) {
        return res.status(400).json({ success: false, message: 'Refresh token is required' });
      }

      const result = await authService.refresh(refreshToken);

      res.status(200).json({
        success: true,
        message: 'Token refreshed successfully',
        data: result
      });
    } catch (error) {
      if (error.message.includes('invalid') || error.message.includes('expired') || error.message.includes('revoked') || error.message.includes('not active')) {
        return res.status(401).json({ success: false, message: error.message });
      }
      next(error);
    }
  }

  async logout(req, res, next) {
    try {
      const { refreshToken } = req.body;
      await authService.logout(refreshToken);

      res.status(200).json({
        success: true,
        message: 'Logged out successfully',
        data: {}
      });
    } catch (error) {
      next(error);
    }
  }

  async getCurrentUser(req, res, next) {
    try {
      const userId = req.user.id;
      const user = await authService.getCurrentUser(userId);

      res.status(200).json({
        success: true,
        message: 'Current user retrieved successfully',
        data: { user }
      });
    } catch (error) {
      next(error);
    }
  }

  async registerOrganization(req, res, next) {
    try {
      const { orgName, email, password, firstName, lastName } = req.body;

      if (!orgName || !email || !password || !firstName || !lastName) {
         return res.status(400).json({ success: false, message: 'All fields are required' });
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
         return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
      }

      // Basic password validation
      if (password.length < 8) {
         return res.status(400).json({ success: false, message: 'Password must be at least 8 characters long' });
      }

      await authService.registerOrganization({ orgName, email, password, firstName, lastName });

      res.status(201).json({
        success: true,
        message: 'Organization registered successfully. You can now log in.',
        data: {}
      });
    } catch (error) {
      if (
        error.status === 409 ||
        error.code === 'ER_DUP_ENTRY' ||
        error.errno === 1062 ||
        error.message === 'Email is already in use' ||
        (error.message && error.message.toLowerCase().includes('duplicate entry'))
      ) {
        return res.status(409).json({ success: false, message: 'Email is already in use' });
      }
      next(error);
    }
  }

  async verifyActivationToken(req, res, next) {
    try {
      const token = req.query.token || req.body?.token;
      const identifier = req.query.identifier || req.body?.identifier;
      const tempPassword = req.query.tempPassword || req.body?.tempPassword;

      if (!token && (!identifier || !tempPassword)) {
        return res.status(400).json({ success: false, message: 'Activation token or temporary credentials are required' });
      }

      let result;
      if (token) {
        result = await authService.verifyActivationToken(token);
      } else {
        result = await authService.verifyActivationCredentials(identifier, tempPassword);
      }

      res.status(200).json({
        success: true,
        message: 'Activation details verified successfully',
        data: result
      });
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }

  async activateAccount(req, res, next) {
    try {
      const { token, identifier, tempPassword, password } = req.body;
      if (!token && (!identifier || !tempPassword)) {
        return res.status(400).json({ success: false, message: 'Activation token or temporary credentials are required' });
      }

      if (!password || password.length < 8) {
        return res.status(400).json({ success: false, message: 'Permanent password must be at least 8 characters long' });
      }

      const result = await authService.activateAccount({ token, identifier, tempPassword, password });
      res.status(200).json({
        success: true,
        message: 'Account activated successfully. You can now log in with your permanent password.',
        data: result
      });
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }
}

module.exports = new AuthController();
