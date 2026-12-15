import { z } from "zod";
import { passwordSchema } from "@/lib/validation/auth";

export const profileUpdate = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number")
    .or(z.literal(""))
    .nullish(),
});

export const passwordChange = z
  .object({ currentPassword: z.string().min(1, "Enter your current password").max(200), newPassword: passwordSchema })
  .refine((v) => v.currentPassword !== v.newPassword, { message: "Choose a password different from the current one", path: ["newPassword"] });

export type ProfileUpdate = z.infer<typeof profileUpdate>;
export type PasswordChange = z.infer<typeof passwordChange>;
