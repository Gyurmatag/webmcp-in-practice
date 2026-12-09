import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// Every page reads the session cookie, so nothing is prerendered or cached: no incremental cache needed.
export default defineCloudflareConfig();
