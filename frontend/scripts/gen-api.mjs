import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(currentDir, '..');
const backendOpenApi = path.resolve(
  frontendRoot,
  '../backend/src/main/resources/openapi.json',
);
const outputPath = path.resolve(frontendRoot, 'src/shared/api/schema.d.ts');

if (!existsSync(backendOpenApi)) {
  console.error(
    `[gen:api] OpenAPI contract not found at ${backendOpenApi}. Run "./gradlew generateOpenApiDocs" in backend/ first.`,
  );
  process.exit(1);
}

console.info(`[gen:api] Generating types from ${backendOpenApi}`);

const binName =
  process.platform === 'win32' ? 'openapi-typescript.cmd' : 'openapi-typescript';
const binPath = path.resolve(frontendRoot, 'node_modules/.bin', binName);

execFileSync(binPath, [backendOpenApi, '-o', outputPath], {
  stdio: 'inherit',
  cwd: frontendRoot,
});
