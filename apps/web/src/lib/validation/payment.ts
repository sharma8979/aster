import { z } from "zod";

export const verifyBody = z.object({
  razorpay_order_id: z.string().min(5).max(64),
  razorpay_payment_id: z.string().min(5).max(64),
  razorpay_signature: z.string().min(32).max(128),
});

export const refundBody = z.object({
  amountPaise: z.number().int().positive().max(100_000_000).optional(),
  reason: z.string().trim().min(3).max(200),
});

export const paymentListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["CREATED", "PENDING", "CAPTURED", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED"]).optional(),
});
