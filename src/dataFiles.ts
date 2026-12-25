/** What the program keeps on the disk: the names stand for files. Everything is read at the start, and changes are written in the background. */
export interface DataBridge {
  load(): Promise<{ files: Record<string, string>; broken: string[] }>;
  save(files: Record<string, string>, removed: string[]): Promise<void>;
}

export class DataFiles {
  private readonly bridge: DataBridge;
  private readonly files: Map<string, string>;
  /** Not on the disk yet. Null removes the file. */
  private waiting = new Map<string, string | null>();
  private writing: Promise<void> | null = null;
  private failed: (error: unknown) => void = () => {};
  /** Files that could not be understood. */
  readonly broken: string[];

  constructor(bridge: DataBridge, { files, broken }: { files: Record<string, string>; broken: string[] }) {
    this.bridge = bridge;
    this.files = new Map(Object.entries(files));
    this.broken = broken;
  }

  names() { return [...this.files.keys()]; }
  get(name: string) { return this.files.get(name) ?? null; }

  /** Null removes the file. */
  set(name: string, content: string | null) {
    if (this.get(name) === content && !this.waiting.has(name)) return;
    if (content === null) this.files.delete(name); else this.files.set(name, content);
    this.waiting.set(name, content);
    this.writing ??= this.write();
  }

  onError(listener: (error: unknown) => void) { this.failed = listener; }

  /** Ends when everything is on the disk. */
  async saved() { while (this.writing) await this.writing; if (this.waiting.size) throw new Error('unsaved'); }

  /** Changes made during a write go together into the next one. After a failure they wait for the next change. */
  private async write() {
    await Promise.resolve();
    while (this.waiting.size) {
      const batch = this.waiting;
      this.waiting = new Map();
      const files = [...batch].filter((entry): entry is [string, string] => entry[1] !== null);
      try { await this.bridge.save(Object.fromEntries(files), [...batch].filter(([, content]) => content === null).map(([name]) => name)); }
      catch (error) {
        this.waiting = new Map([...batch, ...this.waiting]);
        this.failed(error);
        break;
      }
    }
    this.writing = null;
  }
}

/** Names that Windows does not allow for a file, also with an extension. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/;

/** The name of the file with a profile. An id that cannot be a name of a file gets one made from its characters. */
export function profileFile(id: string): string {
  if (/^[a-z0-9-]{1,80}$/.test(id) && !RESERVED.test(id)) return `profiles/${id}`;
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const char of id) {
    const code = char.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `profiles/id-${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}
