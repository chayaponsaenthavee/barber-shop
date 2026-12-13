import { z } from 'zod';

/**
 * At least 8 characters with a letter and a digit. Long random strings are
 * accepted too; nothing here forces a symbol that people would write down.
 */
const strongPassword = z
  .string()
  .min(8)
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a digit');

export const signUpSchema = z.object({
  email: z.email().max(254),
  password: strongPassword,
  name: z.string().trim().min(1).max(80),
});
export type SignUpBody = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});
export type SignInBody = z.infer<typeof signInSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1).max(512),
});
export type RefreshTokenBody = z.infer<typeof refreshTokenSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: strongPassword,
});
export type ChangePasswordBody = z.infer<typeof changePasswordSchema>;
