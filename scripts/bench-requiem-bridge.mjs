import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { createServer } from 'node:http';

const [, , filename, vitePort = '5173', bridgePort = '5186'] = process.argv;
if (!filename) throw Error('Usage: node scripts/bench-requiem-bridge.mjs <local PDF> [vite port] [bridge port]');
const source = await realpath(filename);
const origin = `http://localhost:${vitePort}`;
const ghostscript = process.platform === 'win32' ? 'gswin64c' : 'gs';

// Fixed local input and origin. Browser requests can specify only a page and bounded dimensions.
createServer((request, response) => {
	if (request.method !== 'GET' || request.headers.origin !== origin) {
		response.writeHead(403).end();
		return;
	}
	response.setHeader('Access-Control-Allow-Origin', origin);
	const url = new URL(request.url, origin);
	const [page, width, height] = ['page', 'width', 'height'].map(
		(key) => Number(url.searchParams.get(key))
	);
	const pixels = width * height;
	if (![page, width, height].every(Number.isSafeInteger) ||
		page < 1 || page > 121 || width < 1 || height < 1 || pixels > 12_000_000) {
		response.writeHead(400).end();
		return;
	}
	const sampling = [4, 3, 2, 1].find((factor) => pixels * factor ** 2 <= 24_000_000) ?? 1;
	execFile(ghostscript, [
		'-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dFIXEDMEDIA', '-dPDFFitPage',
		'-dUseCropBox', '-sDEVICE=png16m', '-sOutputFile=%stdout%',
		`-r${72 * sampling}`, `-g${width * sampling}x${height * sampling}`,
		`-dDownScaleFactor=${sampling}`, `-dFirstPage=${page}`, `-dLastPage=${page}`, '-f', source
	], {
		encoding: 'buffer', timeout: 5000, maxBuffer: 50_000_000,
		env: { ...process.env, GS_OPTIONS: '' }
	}, (error, png) => {
		if (error) response.writeHead(500).end();
		else response.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
	});
}).listen(Number(bridgePort), '127.0.0.1', () => {
	console.log(`Requiem benchmark bridge is ready at http://127.0.0.1:${bridgePort}/`);
});
