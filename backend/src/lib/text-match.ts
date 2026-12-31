import {Prisma} from '@prisma/client';

/** SQLite LIKE already matches ASCII case-insensitively. PostgreSQL requires
 * ILIKE (Prisma's insensitive mode). Detect the generated client's capability,
 * never an untrusted request parameter or a second database connection.
 */
const supportsInsensitiveMode=Object.prototype.hasOwnProperty.call(Prisma,'QueryMode');
type Pattern={contains:string}|{startsWith:string}|{endsWith:string};
export function textMatch<T extends Pattern>(pattern:T):T&{mode?:'insensitive'}{
  return supportsInsensitiveMode?{...pattern,mode:'insensitive'}:pattern;
}
