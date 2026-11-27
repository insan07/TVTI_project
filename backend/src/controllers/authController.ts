import { Request, Response } from 'express';
import User from '../models/User';
import Application from '../models/Application';
import bcrypt from 'bcryptjs';
import { sendOtp, verifyOtp, isEmailVerified, consumeEmailVerification, isValidEmail } from '../services/otpService';
import { sendPasswordResetOtpEmail } from '../services/emailService';
import crypto from 'crypto';
import { changeAccountPassword } from '../services/passwordChange';
import { PracticalError } from '../services/practicalScheduling';
import { generateSessionToken } from '../config/auth';
import { withAccountCredentialLock } from '../services/accountCredentialLock';
import type { AuthRequest } from '../middleware/authMiddleware';

export const login = async (req: Request, res: Response): Promise<void> => {
  const { email, identifier, password } = req.body;
  const loginId = String(identifier || email || '').trim();
  const passStr = String(password ?? '');
  try {
    if (!loginId || !passStr) {
      res.status(400).json({ message: 'Registration Number / Email and Password are required' });
      return;
    }

    const user = await User.findOne({
      $or: [
        { email: loginId.toLowerCase() },
        { index_number: loginId },
        { index_number: loginId.toUpperCase() },
        { index_number: new RegExp(`^${loginId.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
        { registration_number: loginId },
        { registration_number: loginId.toUpperCase() },
        { registration_number: new RegExp(`^${loginId.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') }
      ]
    });

    if (!user) {
      res.status(401).json({ message: 'Invalid Registration Number/Email or Password' });
      return;
    }

    if (!user.is_active) {
      if (user.role === 'student' && user.index_number) {
        res.status(401).json({ message: 'Your account has been deactivated. Please contact the TVTI administration.' });
      } else {
        res.status(401).json({ message: 'Account is pending approval or inactive' });
      }
      return;
    }

    if (!user.password_hash) {
      res.status(401).json({ message: 'Invalid Registration Number/Email or Password' });
      return;
    }

    const isMatch = await bcrypt.compare(passStr, user.password_hash);
    if (!isMatch) {
      res.status(401).json({ message: 'Invalid Registration Number/Email or Password' });
      return;
    }

    // Check if temporary password has expired (7 days limit)
    if (user.must_change_password && user.temp_password_expires_at) {
      if (new Date() > new Date(user.temp_password_expires_at)) {
        res.status(400).json({
          message: 'Your temporary password has expired after 7 days. Please contact TVTI Admin for a password reset.'
        });
        return;
      }
    }

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      index_number: user.index_number,
      registration_number: user.registration_number,
      profile_photo: user.profile_photo,
      must_change_password: user.must_change_password || false,
      token: generateSessionToken(user),
    });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(500).json({
      message: 'Server error during login',
    });
  }
};

export const forceChangePassword = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await changeAccountPassword(req.user._id, req.body, req.user.session_version || 0);
    res.json({ message: 'Password updated successfully. Access granted.', token: generateSessionToken(user), user: {
      _id: user._id, name: user.name, email: user.email, role: user.role,
      index_number: user.index_number, registration_number: user.registration_number,
      profile_photo: user.profile_photo, must_change_password: false,
    } });
  } catch (error) {
    res.status(error instanceof PracticalError ? error.status : 500).json({ message: error instanceof PracticalError ? error.message : 'Password could not be changed.' });
  }
};

export const checkEligibility = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, nic } = req.body;

    if (email) {
      const cleanEmail = String(email).toLowerCase().trim();
      const existingUser = await User.findOne({ email: cleanEmail });
      if (existingUser) {
        res.status(400).json({
          success: false,
          message: 'An account with this email address is already registered. Please log in to your account.'
        });
        return;
      }

      const approvedApp = await Application.findOne({ email: cleanEmail, status: 'approved' });
      if (approvedApp) {
        res.status(400).json({
          success: false,
          message: 'An approved application already exists for this email address. Please log in.'
        });
        return;
      }
    }

    if (nic && String(nic).trim()) {
      const cleanNic = String(nic).trim();
      const existingUserNic = await User.findOne({ nic: cleanNic });
      if (existingUserNic) {
        res.status(400).json({
          success: false,
          message: `The NIC number (${cleanNic}) is already registered to an existing student account.`
        });
        return;
      }

      const approvedAppNic = await Application.findOne({ nic_number: cleanNic, status: 'approved' });
      if (approvedAppNic) {
        res.status(400).json({
          success: false,
          message: `The NIC number (${cleanNic}) is already registered to an approved student application.`
        });
        return;
      }
    }

    res.status(200).json({ success: true, message: 'Eligible for registration' });
  } catch (error: any) {
    console.error('Check eligibility error:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error checking eligibility' });
  }
};

export const sendOtpHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = req.body;
    if (typeof email !== 'string' || !isValidEmail(email.trim())) {
      res.status(400).json({ success: false, message: 'A valid email address is required' });
      return;
    }

    const cleanEmail = String(email).toLowerCase().trim();

    // 1. Pre-check if an active user already exists with this email
    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      res.status(400).json({
        success: false,
        message: 'An account with this email address is already registered. Please log in to your account.'
      });
      return;
    }

    // 2. Pre-check if an approved student application exists for this email
    const approvedApp = await Application.findOne({ email: cleanEmail, status: 'approved' });
    if (approvedApp) {
      res.status(400).json({
        success: false,
        message: 'An approved application already exists for this email address. Please log in.'
      });
      return;
    }

    const result = await sendOtp(cleanEmail);
    if (!result.success) {
      res.status(result.code === 'EMAIL_DELIVERY_UNAVAILABLE' ? 503 : 400).json(result);
      return;
    }

    res.status(200).json(result);
  } catch (error: any) {
    console.error('Send OTP error:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error sending OTP' });
  }
};

export const verifyOtpHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      res.status(400).json({ success: false, message: 'Email and OTP are required' });
      return;
    }

    const result = await verifyOtp(email, otp);
    if (!result.success) {
      res.status(400).json(result);
      return;
    }

    res.status(200).json(result);
  } catch (error: any) {
    console.error('Verify OTP error:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error verifying OTP' });
  }
};

export const register = async (req: Request, res: Response): Promise<void> => {
  const { name, email, password, phone, nic, desired_course } = req.body;
  try {
    if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !isValidEmail(email.trim()) || email.length > 254 || typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
      res.status(400).json({ message: 'Name, valid email, and a password of at least 6 characters and at most 72 bytes are required.' });
      return;
    }
    if (!email) {
      res.status(400).json({ message: 'Email is required' });
      return;
    }

    const verified = await isEmailVerified(email);
    if (!verified) {
      res.status(400).json({ message: 'Email address must be verified via OTP before registering.' });
      return;
    }

    const userExists = await User.findOne({ email: email.toLowerCase().trim() });
    if (userExists) {
      res.status(400).json({ message: 'User already exists' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    const user = await User.create({
      name,
      email: email.toLowerCase().trim(),
      password_hash,
      role: 'student', // default self-registration role
      phone,
      nic,
      desired_course,
      is_active: false, // pending admin approval
    });

    await consumeEmailVerification(email);

    res.status(201).json({
      message: 'Registration successful. Waiting for admin approval.',
      _id: user._id,
    });
  } catch (error: any) {
    console.error('Registration error:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
};

export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  const { email } = req.body;

  if (typeof email !== 'string' || !isValidEmail(email.trim()) || email.length > 254) {
    res.status(400).json({ message: 'Email address is required.' });
    return;
  }

  const normalizedEmail = email.toLowerCase().trim();

  try {
    await withAccountCredentialLock(normalizedEmail, async () => {
      const user = await User.findOne({ email: normalizedEmail, is_active: true }).select('+passwordResetOtpSentAt');

      if (user) {
        if (user.passwordResetOtpSentAt && user.passwordResetOtpSentAt.getTime() + 60000 > Date.now()) return;
        // User found. Generate 6-digit OTP
        const otp = crypto.randomInt(100000, 1000000).toString();
        const salt = await bcrypt.genSalt(10);
        const otpHash = await bcrypt.hash(otp, salt);
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 mins

        // Send OTP email
        const delivery = await sendPasswordResetOtpEmail({ to: normalizedEmail, otp });
        if (!delivery.success || delivery.simulated) throw new PracticalError(503, 'Verification email could not be delivered. Please try again.');

        // Store in DB
        user.passwordResetOtpHash = otpHash;
        user.passwordResetOtpExpiresAt = expiresAt;
        user.passwordResetOtpSentAt = new Date();
        user.passwordResetOtpAttempts = 0;
        user.passwordResetCredentialHash = user.password_hash;
        user.passwordResetTokenHash = undefined;
        user.passwordResetTokenExpiresAt = undefined;
        await user.save();
      }
    });

    // Always return the same generic message to prevent account enumeration
    res.json({ message: 'If an account exists for this email address, a verification code has been sent.' });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(error instanceof PracticalError ? error.status : 500).json({ message: error instanceof PracticalError ? error.message : 'Server error processing forgot password request.' });
  }
};

export const verifyResetOtp = async (req: Request, res: Response): Promise<void> => {
  const { email, otp } = req.body;

  if (typeof email !== 'string' || !isValidEmail(email.trim()) || email.length > 254 || typeof otp !== 'string' || !/^\d{6}$/.test(otp)) {
    res.status(400).json({ message: 'Email and OTP are required.' });
    return;
  }

  const normalizedEmail = email.toLowerCase().trim();

  try {
    await withAccountCredentialLock(normalizedEmail, async () => {
      const user = await User.findOne({ email: normalizedEmail, is_active: true }).select('+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetOtpAttempts +passwordResetCredentialHash');
      if (!user || !user.passwordResetOtpHash || !user.passwordResetOtpExpiresAt || user.passwordResetCredentialHash !== user.password_hash) {
        res.status(400).json({ message: 'Invalid or expired OTP. Please request a new one.' });
        return;
      }

      if (new Date() > user.passwordResetOtpExpiresAt) {
        res.status(400).json({ message: 'This verification code has expired. Please request a new code.' });
        return;
      }

      if ((user.passwordResetOtpAttempts || 0) >= 5) {
        res.status(400).json({ message: 'Too many incorrect attempts. Request a new code.' });
        return;
      }
      user.passwordResetOtpAttempts = (user.passwordResetOtpAttempts || 0) + 1;
      await user.save();

      const isMatch = await bcrypt.compare(otp, user.passwordResetOtpHash);
      if (!isMatch) {
        res.status(400).json({ message: 'The verification code is incorrect.' });
        return;
      }

      // OTP is valid. Generate short-lived reset token
      const resetToken = crypto.randomBytes(32).toString('hex');
      const salt = await bcrypt.genSalt(10);
      const tokenHash = await bcrypt.hash(resetToken, salt);
      const tokenExpiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins for resetting

      user.passwordResetTokenHash = tokenHash;
      user.passwordResetTokenExpiresAt = tokenExpiresAt;

      // Clear OTP so it cannot be reused
      user.passwordResetOtpHash = undefined;
      user.passwordResetOtpExpiresAt = undefined;
      await user.save();

      res.json({
        message: 'OTP verified successfully.',
        resetToken: `${user._id}.${resetToken}`
      });
    });
  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(error instanceof PracticalError ? error.status : 500).json({ message: error instanceof PracticalError ? error.message : 'Server error verifying OTP.' });
  }
};

export const resendResetOtp = async (req: Request, res: Response): Promise<void> => {
  // Optional: we can implement a cooldown check here.
  // For simplicity, we just generate a new one and overwrite.
  // Clear any pending reset token since we are starting over
  // 10 mins
  // Resends now share the enforced cooldown and delivery checks above.
  return forgotPassword(req, res);
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  const { resetToken, newPassword } = req.body;

  if (typeof resetToken !== 'string' || !/^[a-f\d]{24}\.[a-f\d]{64}$/i.test(resetToken) || typeof newPassword !== 'string' || newPassword.length < 6 || Buffer.byteLength(newPassword, 'utf8') > 72) {
    res.status(400).json({ message: 'A valid reset token and a password of 6 to 72 bytes are required.' });
    return;
  }

  try {
    const parts = resetToken.split('.');
    if (parts.length !== 2) {
      res.status(400).json({ message: 'Invalid reset token format.' });
      return;
    }
    const [userId, rawToken] = parts;

    const initial = await User.findById(userId);
    if (!initial) { res.status(400).json({ message: 'Invalid password reset session.' }); return; }
    await withAccountCredentialLock(initial.email, async () => {
      const user = await User.findById(userId).select('+passwordResetTokenHash +passwordResetTokenExpiresAt +passwordResetCredentialHash');
      if (!user || !user.is_active || !user.passwordResetTokenHash || !user.passwordResetTokenExpiresAt || user.passwordResetCredentialHash !== user.password_hash) {
        res.status(400).json({ message: 'This password reset session has expired or is invalid. Please start again.' });
        return;
      }

      if (new Date() > user.passwordResetTokenExpiresAt) {
        res.status(400).json({ message: 'This password reset session has expired. Please start again.' });
        return;
      }

      const isMatch = await bcrypt.compare(rawToken, user.passwordResetTokenHash);
      if (!isMatch) {
        res.status(400).json({ message: 'This password reset session is invalid. Please start again.' });
        return;
      }

      // Hash new password
      const salt = await bcrypt.genSalt(10);
      user.password_hash = await bcrypt.hash(newPassword, salt);

      // Clear all reset credentials
      user.passwordResetOtpHash = undefined;
      user.passwordResetOtpExpiresAt = undefined;
      user.passwordResetTokenHash = undefined;
      user.passwordResetTokenExpiresAt = undefined;
      user.passwordResetCredentialHash = undefined;
      user.passwordResetOtpAttempts = undefined;
      user.passwordResetOtpSentAt = undefined;
      user.must_change_password = false;
      user.temp_password_expires_at = undefined;
      user.password_set_at = new Date();
      user.session_version = (user.session_version || 0) + 1;

      await user.save();

      res.json({ message: 'Password reset successfully.' });
    });
  } catch (error) {
    console.error('Reset Password error:', error);
    res.status(error instanceof PracticalError ? error.status : 500).json({ message: error instanceof PracticalError ? error.message : 'Server error resetting password.' });
  }
};
