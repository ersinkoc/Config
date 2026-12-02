/**
 * Path utilities for getting, setting, and manipulating nested object values
 * using dot notation (e.g., 'database.host', 'features.logging.level').
 */

/**
 * Reads an own property. Inherited members such as `constructor` or
 * `__proto__` are never treated as configuration values.
 */
function readOwn(record: unknown, key: string): unknown {
  if (record === null || typeof record !== 'object') {
    return undefined;
  }
  return Object.hasOwn(record, key) ? (record as Record<string, unknown>)[key] : undefined;
}

/**
 * Writes an own data property without invoking inherited setters, so keys
 * like `__proto__` can never replace an object's prototype.
 */
export function writeOwn(record: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(record, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } else {
    record[key] = value;
  }
}

/**
 * Converts a dot-notation path to an array of path segments.
 *
 * @param path - Dot-notation path (e.g., 'database.host')
 * @returns Array of path segments
 *
 * @example
 * ```typescript
 * toPathSegments('database.host') // ['database', 'host']
 * toPathSegments('plugins[0].name') // ['plugins', '0', 'name']
 * ```
 */
export function toPathSegments(path: string): string[] {
  if (!path || typeof path !== 'string') {
    return [];
  }

  const segments: string[] = [];
  let current = '';
  let inBrackets = false;
  let bracketContent = '';

  for (let i = 0; i < path.length; i++) {
    const char = path[i];

    if (char === '[') {
      if (current) {
        segments.push(current);
        current = '';
      }
      inBrackets = true;
      bracketContent = '';
    } else if (char === ']') {
      // Always push bracket content, even if empty (for empty brackets [])
      segments.push(bracketContent);
      bracketContent = '';
      inBrackets = false;
    } else if (char === '.' && !inBrackets) {
      if (current) {
        segments.push(current);
        current = '';
      }
    } else if (inBrackets) {
      bracketContent += char;
    } else {
      current += char;
    }
  }

  if (current) {
    segments.push(current);
  }

  return segments;
}

/**
 * Gets a value from a nested object using dot notation.
 *
 * @param obj - Object to get value from
 * @param path - Dot-notation path (e.g., 'database.host')
 * @param defaultValue - Default value if path doesn't exist
 * @returns Value at path or defaultValue
 *
 * @example
 * ```typescript
 * const obj = { database: { host: 'localhost', port: 5432 } };
 * get(obj, 'database.host') // 'localhost'
 * get(obj, 'database.password', 'default') // 'default'
 * ```
 */
export function get<T = unknown>(obj: unknown, path: string, defaultValue?: T): T | undefined {
  if (!obj || !path) {
    return defaultValue;
  }

  const segments = toPathSegments(path);
  let current: unknown = obj;

  for (const segment of segments) {
    current = readOwn(current, segment);
    if (current === undefined) {
      return defaultValue;
    }
  }

  return current !== undefined ? (current as T) : defaultValue;
}

/**
 * Sets a value in a nested object using dot notation.
 *
 * @param obj - Object to set value in
 * @param path - Dot-notation path (e.g., 'database.host')
 * @param value - Value to set
 *
 * @example
 * ```typescript
 * const obj = { database: {} };
 * set(obj, 'database.host', 'localhost');
 * // obj = { database: { host: 'localhost' } }
 * ```
 */
export function set(obj: unknown, path: string, value: unknown): void {
  if (!obj || !path) {
    return;
  }

  const segments = toPathSegments(path);

  if (segments.length === 0) {
    return;
  }

  let current: unknown = obj;

  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    if (segment === undefined) continue;

    const record = current as Record<string, unknown>;
    const next = readOwn(record, segment);
    if (next === null || typeof next !== 'object') {
      const nextSegment = segments[i + 1];
      // Check if next segment is a numeric string (array index)
      const isNumericIndex = typeof nextSegment === 'string' && /^\d+$/.test(nextSegment);
      writeOwn(record, segment, isNumericIndex ? [] : {});
    }

    current = record[segment];
  }

  const lastSegment = segments[segments.length - 1];
  if (lastSegment !== undefined) {
    writeOwn(current as Record<string, unknown>, lastSegment, value);
  }
}

/**
 * Checks if a path exists in an object.
 *
 * @param obj - Object to check
 * @param path - Dot-notation path
 * @returns True if path exists
 *
 * @example
 * ```typescript
 * const obj = { database: { host: 'localhost' } };
 * has(obj, 'database.host') // true
 * has(obj, 'database.port') // false
 * ```
 */
export function has(obj: unknown, path: string): boolean {
  if (!obj || !path) {
    return false;
  }

  const segments = toPathSegments(path);
  let current: unknown = obj;

  for (const segment of segments) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, segment)) {
      return false;
    }

    current = (current as Record<string, unknown>)[segment];
  }

  return true;
}

/**
 * Deletes a value from a nested object using dot notation.
 *
 * @param obj - Object to delete from
 * @param path - Dot-notation path
 * @returns True if value was deleted
 *
 * @example
 * ```typescript
 * const obj = { database: { host: 'localhost', port: 5432 } };
 * delete(obj, 'database.port') // true
 * // obj = { database: { host: 'localhost' } }
 * ```
 */
export function deletePath(obj: unknown, path: string): boolean {
  if (!obj || !path) {
    return false;
  }

  const segments = toPathSegments(path);

  if (segments.length === 0) {
    return false;
  }

  const lastSegment = segments[segments.length - 1];
  let current: unknown = obj;

  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    if (segment === undefined) return false;

    current = readOwn(current, segment);
    if (current === null || typeof current !== 'object') {
      return false;
    }
  }

  const record = current as Record<string, unknown>;
  if (lastSegment !== undefined && Object.hasOwn(record, lastSegment)) {
    delete record[lastSegment];
    return true;
  }

  return false;
}

/**
 * Creates a deep clone of an object.
 *
 * @param obj - Object to clone
 * @returns Deep clone of object
 *
 * @example
 * ```typescript
 * const obj = { database: { host: 'localhost' } };
 * const clone = deepClone(obj);
 * clone.database.host = 'different';
 * // obj.database.host remains 'localhost'
 * ```
 */
export function deepClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (obj instanceof Date) {
    return new Date(obj.getTime()) as unknown as T;
  }

  if (obj instanceof Array) {
    return obj.map((item: unknown) => deepClone(item)) as unknown as T;
  }

  const cloned: Record<string, unknown> = {};

  for (const key of Object.keys(obj)) {
    writeOwn(cloned, key, deepClone((obj as Record<string, unknown>)[key]));
  }

  return cloned as T;
}

/**
 * Gets all paths in an object (leaf nodes only).
 *
 * @param obj - Object to inspect
 * @param prefix - Path prefix (internal use)
 * @returns Array of paths
 *
 * @example
 * ```typescript
 * const obj = { database: { host: 'localhost', port: 5432 } };
 * getAllPaths(obj) // ['database.host', 'database.port']
 * ```
 */
export function getAllPaths(obj: unknown, prefix = ''): string[] {
  const paths: string[] = [];

  if (!obj || typeof obj !== 'object') {
    return paths;
  }

  // Handle arrays
  if (Array.isArray(obj)) {
    obj.forEach((item, index) => {
      const path = prefix ? `${prefix}[${index}]` : `[${index}]`;
      if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
        paths.push(...getAllPaths(item, path));
      } else {
        paths.push(path);
      }
    });
    return paths;
  }

  // Handle objects
  for (const key in obj) {
    if (!Object.hasOwn(obj, key)) {
      continue;
    }

    const value = (obj as Record<string, unknown>)[key];
    const path = prefix ? `${prefix}.${key}` : key;

    if (value !== null && typeof value === 'object') {
      if (Array.isArray(value)) {
        // Check if array contains objects (non-leaf)
        const hasObjects = value.some(
          (item) => item !== null && typeof item === 'object' && !Array.isArray(item)
        );
        if (hasObjects) {
          paths.push(...getAllPaths(value, path));
        } else {
          paths.push(path);
        }
      } else {
        paths.push(...getAllPaths(value, path));
      }
    } else {
      paths.push(path);
    }
  }

  return paths;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
  );
}

function sameLeaf(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length && a.every((item, index) => diffPaths(item, b[index]).length === 0)
    );
  }
  return Object.is(a, b);
}

/**
 * Lists the paths whose values differ between two configuration snapshots.
 * Objects are compared key by key; arrays and scalars are compared as whole values.
 *
 * @example
 * ```typescript
 * diffPaths({ db: { host: 'a', port: 1 } }, { db: { host: 'b', port: 1 } }) // ['db.host']
 * ```
 */
export function diffPaths(before: unknown, after: unknown, prefix = ''): string[] {
  if (!isPlainRecord(before) || !isPlainRecord(after)) {
    return sameLeaf(before, after) ? [] : [prefix];
  }

  const changed: string[] = [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    const path = prefix ? `${prefix}.${key}` : key;
    const inBefore = Object.hasOwn(before, key);
    const inAfter = Object.hasOwn(after, key);
    if (inBefore !== inAfter) {
      changed.push(path);
    } else {
      changed.push(...diffPaths(before[key], after[key], path));
    }
  }
  return changed;
}
