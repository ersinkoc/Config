import { loadTypeScriptSource } from '@oxog/config';
import { jsonParserPlugin } from '@oxog/config/plugins';

export const read: (file: string) => Promise<Record<string, unknown>> = loadTypeScriptSource;
export const plugin = jsonParserPlugin;
