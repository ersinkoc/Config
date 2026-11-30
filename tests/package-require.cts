import config = require('@oxog/config');
import plugins = require('@oxog/config/plugins');

const read: (file: string) => Promise<Record<string, unknown>> = config.loadTypeScriptSource;
const plugin = plugins.jsonParserPlugin;

export = { read, plugin };
