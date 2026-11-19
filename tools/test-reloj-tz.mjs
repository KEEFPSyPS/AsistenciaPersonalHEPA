/**
 * Ejecuta `tools/test-reloj-bloqueo.mjs` en las TRES zonas horarias pedidas.
 * Cada ejecucion es independiente (emulador arriba con `npm run test:reloj`).
 */
import { spawnSync } from "node:child_process";
const zonas = ["UTC", "America/Los_Angeles", "America/Mexico_City"];
let fallos = 0;
for (const tz of zonas) {
  console.log(`\n===== TZ=${tz} =====`);
  const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "test:reloj"], { stdio: "inherit", shell: true, env: { ...process.env, TZ: tz } });
  if (r.status !== 0) fallos += 1;
}
console.log(fallos === 0 ? "\nLas tres zonas horarias pasaron." : `\n${fallos} zona(s) con fallos.`);
process.exit(fallos === 0 ? 0 : 1);
