import type { Role } from '../db/schema.js';

/** The signed-in user, as carried by `@CurrentUser()` and `AuthenticationContext`. */
export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
  }
}
