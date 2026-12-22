import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";

export function validateObjectId(...paramNames: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    for (const name of paramNames) {
      const value = req.params[name];
      if (!value || !mongoose.isValidObjectId(value)) {
        res.status(400).json({ message: `Mã định danh "${name}" không hợp lệ.` });
        return;
      }
    }
    next();
  };
}
