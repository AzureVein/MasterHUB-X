/** What the user sees before the report leaves the computer. */
export interface Report { version: string; windows: string; words: string; state: string; logs: string }

const address = (repository: string, fields: Record<string, string>) => `${repository}/issues/new?${new URLSearchParams(Object.entries(fields).filter(([, value]) => value.trim()))}`;
/** GitHub refuses longer addresses. */
const LONGEST = 7500;

/** The page with a new issue. The form is already filled; the user completes and sends it. */
export function reportUrl(repository: string, { words, logs, ...rest }: Report): string {
  const lines = logs.split('\n');
  // The newest errors are at the end.
  for (;;) {
    const url = address(repository, { template: 'bug_report.yml', ...rest, description: words, logs: lines.join('\n') });
    if (url.length <= LONGEST || !lines.length) return url;
    lines.shift();
  }
}
export const ideaUrl = (repository: string, words: string) => address(repository, { template: 'feature_request.yml', problem: words });

/** The same as plain text, for sending in another way. */
export const reportText = ({ version, windows, words, state, logs }: Report, problem: boolean): string => problem
  ? [words, `MasterHUB X ${version}, ${windows}`, state, logs].map((part) => part.trim()).filter(Boolean).join('\n\n') : `${words.trim()}\n\nMasterHUB X ${version}`;
