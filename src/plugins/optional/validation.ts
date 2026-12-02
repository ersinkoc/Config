/**
 * Validation plugin - validates the merged configuration against a JSON Schema subset.
 */

import type { ConfigKernel } from '../../kernel.js';
import type { ConfigPlugin } from '../../types.js';
import { ValidationError } from '../../errors.js';
import type { ValidationIssue } from '../../errors.js';

/**
 * Supported JSON Schema keywords.
 */
export interface ValidationSchema {
  type?: SchemaType | SchemaType[];
  enum?: readonly unknown[];
  const?: unknown;
  /** Value applied by the validation plugin when the property is missing. */
  default?: unknown;

  // Numbers
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;

  // Strings
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: 'email' | 'uri' | 'url' | 'hostname' | 'ipv4' | 'port' | 'date-time' | (string & {});

  // Arrays
  items?: ValidationSchema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;

  // Objects
  properties?: Record<string, ValidationSchema>;
  required?: readonly string[];
  additionalProperties?: boolean | ValidationSchema;

  // Composition
  anyOf?: ValidationSchema[];
  oneOf?: ValidationSchema[];
  allOf?: ValidationSchema[];
  not?: ValidationSchema;

  description?: string;
  [keyword: string]: unknown;
}

type SchemaType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null';

/**
 * Validation plugin options.
 */
export interface ValidationOptions {
  /** JSON Schema for validation */
  schema: ValidationSchema | Record<string, unknown>;

  /** Fill in `default` values from the schema for missing properties (default: true) */
  useDefaults?: boolean;
}

/**
 * Creates the validation plugin.
 *
 * Validation runs after all sources are merged. All issues are collected and
 * thrown together as a `ValidationError` whose `errors` lists each path.
 *
 * Supported keywords: `type` (including `integer` and type arrays), `enum`, `const`,
 * `default`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`,
 * `minLength`, `maxLength`, `pattern`, `format`, `items`, `minItems`, `maxItems`,
 * `uniqueItems`, `properties`, `required`, `additionalProperties`, `anyOf`, `oneOf`,
 * `allOf` and `not`.
 *
 * @example
 * ```typescript
 * const config = await loadConfig({
 *   name: 'myapp',
 *   plugins: [validationPlugin({
 *     schema: {
 *       type: 'object',
 *       required: ['port'],
 *       properties: { port: { type: 'integer', minimum: 1, maximum: 65535 } },
 *     },
 *   })],
 * });
 * ```
 */
export function validationPlugin(options: ValidationOptions): ConfigPlugin {
  const schema = options.schema;
  const useDefaults = options.useDefaults ?? true;

  return {
    name: 'validation',
    version: '1.0.0',
    install(kernel: ConfigKernel) {
      kernel.context.validationSchema = schema;
    },
    onAfterMerge(config: unknown) {
      if (useDefaults) {
        applyDefaults(config, schema);
      }
      const errors = validateSchema(config, schema);

      if (errors.length > 0) {
        const summary = errors
          .slice(0, 5)
          .map((issue) => `${issue.path || '<root>'}: ${issue.message}`)
          .join('; ');
        const more = errors.length > 5 ? `; and ${errors.length - 5} more` : '';
        throw new ValidationError(`Configuration validation failed: ${summary}${more}`, errors);
      }

      return config;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
  );
}

function applyDefaults(data: unknown, schema: ValidationSchema): void {
  if (!isRecord(data) || !schema.properties) {
    return;
  }
  for (const [key, propertySchema] of Object.entries(schema.properties)) {
    if (!Object.hasOwn(data, key) && propertySchema.default !== undefined) {
      data[key] = structuredClone(propertySchema.default);
    }
    applyDefaults(data[key], propertySchema);
  }
}

/**
 * Gets the JSON Schema type of a value.
 */
function getType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (value instanceof Date) return 'date';
  return typeof value;
}

function matchesType(value: unknown, type: SchemaType): boolean {
  switch (type) {
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && !Number.isNaN(value);
    case 'object':
      return isRecord(value);
    default:
      return getType(value) === type;
  }
}

function isEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => isEqual(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && isEqual(a[key], b[key]))
    );
  }
  return false;
}

const FORMATS: Record<string, (value: string) => boolean> = {
  email: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
  uri: (value) => /^[a-z][a-z0-9+.-]*:/i.test(value) && URL.canParse(value),
  url: (value) => /^[a-z][a-z0-9+.-]*:/i.test(value) && URL.canParse(value),
  hostname: (value) =>
    value.length <= 253 &&
    value.split('.').every((label) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)),
  ipv4: (value) =>
    /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(value) &&
    value.split('.').every((part) => Number(part) <= 255 && String(Number(part)) === part),
  port: (value) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535,
  'date-time': (value) =>
    /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.test(value) &&
    !Number.isNaN(Date.parse(value)),
};

function describeValue(value: unknown): string {
  return getType(value);
}

/**
 * Validates data against a schema, returning every issue found.
 */
export function validateSchema(
  data: unknown,
  schema: ValidationSchema,
  path = ''
): ValidationIssue[] {
  const errors: ValidationIssue[] = [];
  const issue = (message: string, expected?: string, at = path): void => {
    errors.push({ path: at, message, expected, actual: data });
  };

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => matchesType(data, type))) {
      const expected = types.join(' | ');
      errors.push({
        path,
        message: `Expected type '${expected}', got '${describeValue(data)}'`,
        expected,
        actual: describeValue(data),
      });
      return errors; // Other keywords are meaningless for the wrong type.
    }
  }

  if (schema.enum !== undefined && !schema.enum.some((option) => isEqual(option, data))) {
    issue(
      `Must be one of: ${schema.enum.map((option) => JSON.stringify(option)).join(', ')}`,
      'enum'
    );
  }

  if (schema.const !== undefined && !isEqual(schema.const, data)) {
    issue(`Must equal ${JSON.stringify(schema.const)}`, 'const');
  }

  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum) {
      issue(`Must be >= ${schema.minimum}`, `>= ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && data > schema.maximum) {
      issue(`Must be <= ${schema.maximum}`, `<= ${schema.maximum}`);
    }
    if (schema.exclusiveMinimum !== undefined && data <= schema.exclusiveMinimum) {
      issue(`Must be > ${schema.exclusiveMinimum}`, `> ${schema.exclusiveMinimum}`);
    }
    if (schema.exclusiveMaximum !== undefined && data >= schema.exclusiveMaximum) {
      issue(`Must be < ${schema.exclusiveMaximum}`, `< ${schema.exclusiveMaximum}`);
    }
    if (schema.multipleOf !== undefined && schema.multipleOf > 0) {
      const quotient = data / schema.multipleOf;
      if (Math.abs(quotient - Math.round(quotient)) > 1e-9) {
        issue(`Must be a multiple of ${schema.multipleOf}`, `multiple of ${schema.multipleOf}`);
      }
    }
  }

  if (typeof data === 'string') {
    const length = [...data].length;
    if (schema.minLength !== undefined && length < schema.minLength) {
      issue(`Must be at least ${schema.minLength} characters`, `minLength ${schema.minLength}`);
    }
    if (schema.maxLength !== undefined && length > schema.maxLength) {
      issue(`Must be at most ${schema.maxLength} characters`, `maxLength ${schema.maxLength}`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(data)) {
      issue(`Must match pattern ${schema.pattern}`, `pattern ${schema.pattern}`);
    }
    const checkFormat = schema.format !== undefined ? FORMATS[schema.format] : undefined;
    if (checkFormat && !checkFormat(data)) {
      issue(`Must be a valid ${schema.format}`, schema.format);
    }
  }

  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      issue(`Must have at least ${schema.minItems} items`, `minItems ${schema.minItems}`);
    }
    if (schema.maxItems !== undefined && data.length > schema.maxItems) {
      issue(`Must have at most ${schema.maxItems} items`, `maxItems ${schema.maxItems}`);
    }
    if (
      schema.uniqueItems &&
      data.some((item, index) => data.findIndex((other) => isEqual(other, item)) !== index)
    ) {
      issue('Items must be unique', 'unique items');
    }
    if (schema.items) {
      data.forEach((item, index) => {
        errors.push(...validateSchema(item, schema.items!, `${path}[${index}]`));
      });
    }
  }

  if (isRecord(data)) {
    const childPath = (key: string): string => (path ? `${path}.${key}` : key);

    for (const field of schema.required ?? []) {
      if (!Object.hasOwn(data, field) || data[field] === undefined) {
        errors.push({
          path: childPath(field),
          message: `Required field '${field}' is missing`,
          expected: 'any value',
          actual: undefined,
        });
      }
    }

    const properties = schema.properties ?? {};
    for (const [key, propertySchema] of Object.entries(properties)) {
      // Optional properties are only validated when present.
      if (Object.hasOwn(data, key) && data[key] !== undefined) {
        errors.push(...validateSchema(data[key], propertySchema, childPath(key)));
      }
    }

    if (schema.additionalProperties !== undefined && schema.additionalProperties !== true) {
      for (const key of Object.keys(data)) {
        if (Object.hasOwn(properties, key)) continue;
        if (schema.additionalProperties === false) {
          errors.push({
            path: childPath(key),
            message: `Unknown property '${key}'`,
            expected: 'no additional properties',
            actual: data[key],
          });
        } else {
          errors.push(...validateSchema(data[key], schema.additionalProperties, childPath(key)));
        }
      }
    }
  }

  if (schema.allOf) {
    for (const subschema of schema.allOf) {
      errors.push(...validateSchema(data, subschema, path));
    }
  }

  if (
    schema.anyOf &&
    !schema.anyOf.some((subschema) => validateSchema(data, subschema, path).length === 0)
  ) {
    issue('Must match at least one schema in anyOf', 'anyOf');
  }

  if (schema.oneOf) {
    const matches = schema.oneOf.filter(
      (subschema) => validateSchema(data, subschema, path).length === 0
    ).length;
    if (matches !== 1) {
      issue(`Must match exactly one schema in oneOf (matched ${matches})`, 'oneOf');
    }
  }

  if (schema.not && validateSchema(data, schema.not, path).length === 0) {
    issue('Must not match the schema in not', 'not');
  }

  return errors;
}

export default validationPlugin({ schema: {} });
