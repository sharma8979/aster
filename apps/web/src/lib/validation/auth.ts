import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(72, "At most 72 characters") // bcrypt limit
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/[0-9]/, "Include a number");

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
  /** Authenticator code or recovery code, only for accounts with two-factor on. */
  code: z.string().trim().max(32).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email") });
export const resetSchema = z.object({ token: z.string().min(20).max(200), newPassword: passwordSchema });
export const tokenSchema = z.object({ token: z.string().min(20).max(200) });

export const twoFactorCode = z.object({ code: z.string().trim().min(6).max(32) });
export const twoFactorStart = z.object({ password: z.string().min(1).max(200) });
export const twoFactorConfirm = z.object({ password: z.string().min(1).max(200), code: z.string().trim().min(6).max(32) });
