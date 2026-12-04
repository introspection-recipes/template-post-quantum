import jwt from "jsonwebtoken";

export function issue(subject: string, key: string): string {
  return jwt.sign({ sub: subject }, key, { algorithm: "RS256", expiresIn: "15m" });
}
