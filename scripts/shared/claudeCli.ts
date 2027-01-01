import { spawn } from 'node:child_process';
import os from 'node:os';

const CLAUDE_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_ERROR_PREVIEW_CHARS = 500;

export interface ClaudeRequest {
  model: string;
  stdin: string;
  /** Flags on top of the shared ones: the system prompt, the input and output formats, the effort. */
  extraArgs: readonly string[];
  /** Ctrl+C: kills the claude -p call in flight. */
  signal?: AbortSignal;
}

interface ClaudeReply {
  result: string;
  is_error: boolean;
}

export function isClaudeModel(model: string): boolean {
  return !model.startsWith('gemini');
}

function parseReplyLine(line: string): ClaudeReply | undefined {
  try {
    const reply = JSON.parse(line) as Partial<ClaudeReply>;
    return typeof reply.result === 'string' ? (reply as ClaudeReply) : undefined;
  } catch {
    return undefined;
  }
}

// --output-format json prints the reply alone; stream-json prints one event per line with the reply among them.
function parseReply(stdout: string): ClaudeReply | undefined {
  return stdout.split('\n').map(parseReplyLine).find((reply) => reply !== undefined);
}

// Runs headless Claude Code, so the call uses the Claude subscription rather than an API key.
// It starts outside the repo so the project's CLAUDE.md files stay out of the prompt.
export function runClaude(request: ClaudeRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'claude',
      [
        '-p',
        '--model', request.model,
        '--tools', '',
        '--strict-mcp-config',
        '--disable-slash-commands',
        '--no-session-persistence',
        ...request.extraArgs,
      ],
      { cwd: os.tmpdir(), timeout: CLAUDE_TIMEOUT_MS, signal: request.signal },
    );
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
    child.on('error', reject);
    child.on('close', (exitCode) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const reply = parseReply(stdout);
      if (exitCode !== 0) {
        const details = reply?.result || stdout || Buffer.concat(stderrChunks).toString('utf8');
        reject(new Error(`claude -p exited with ${exitCode}: ${details.slice(0, MAX_ERROR_PREVIEW_CHARS)}`));
        return;
      }
      if (!reply) {
        reject(new Error(`claude -p printed something other than its JSON reply: ${stdout.slice(0, MAX_ERROR_PREVIEW_CHARS)}`));
        return;
      }
      if (reply.is_error) {
        reject(new Error(`claude -p failed: ${reply.result.slice(0, MAX_ERROR_PREVIEW_CHARS)}`));
        return;
      }
      resolve(reply.result);
    });
    child.stdin.end(request.stdin, 'utf8');
  });
}
