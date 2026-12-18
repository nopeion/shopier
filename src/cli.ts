#!/usr/bin/env node
import {
  formatShopierDiagnostics,
  runLiveShopierDiagnostics,
  runShopierDiagnostics,
} from './diagnostics';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const first = args[0];

  if (first === '--help' || first === '-h' || first === 'help') {
    printHelp();
    return;
  }

  const command = first && !first.startsWith('-') ? first : 'doctor';
  const flags = new Set(args.filter((arg) => arg.startsWith('-')));

  if (command === 'doctor') {
    const live = flags.has('--live');
    const json = flags.has('--json');
    const result = live ? await runLiveShopierDiagnostics() : runShopierDiagnostics();

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatShopierDiagnostics(result));
    }

    process.exitCode = result.ok ? 0 : 1;
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp(console.error);
  process.exitCode = 1;
}

function printHelp(write: (line: string) => void = console.log): void {
  write('Usage: shopier <command> [options]');
  write('');
  write('Commands:');
  write('  doctor          Check local Shopier environment configuration');
  write('');
  write('Options:');
  write('  --live          Also probe GET /shop/owner and GET /balance with SHOPIER_PAT');
  write('  --json          Print diagnostic results as JSON');
  write('  -h, --help      Show this help message');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
