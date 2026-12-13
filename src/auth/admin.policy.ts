import { Policy } from '@nestjs/authorization';
import type { AuthUser } from './auth.types.js';

/** Admin-only abilities. Used with `@Can(AdminPolicy, 'manage')`. */
@Policy()
export class AdminPolicy {
  manage(user: AuthUser | null): boolean {
    return user?.role === 'admin';
  }
}
