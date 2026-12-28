/**
 * spex's own processing panel on top of resoFlow's jobs.
 *
 * The panel thinks it writes `nmrproc.com` and runs it. Here its "script" is only the values
 * of its form, kept in the page: Execute hands them to the page, which sends them to the same
 * route as resoFlow's form (`POST …/process`). The server has spex write the real script from
 * them and runs it as a job. No script text leaves the browser, and text that did not come
 * from the form is refused.
 */
import { HttpDataProvider, HttpRequestError } from '@spex/viewer/http';
import type { MenuCommand } from '@spex/viewer';
import api from '../services/api';
import { isActive, processingUrl, type ProcessingForm, type ProcessingRunDetail } from './processing';
import { FID_FILE, HIDDEN_COMMANDS, RunSpectrumProvider, SPECTRUM_FILE } from './spexProvider';

/** The name the panel gives its script, as in the run folder. */
const SCRIPT_FILE = 'nmrproc.com';
/** What its script writes, one file per plane. resoFlow joins them into the spectrum. */
export const FT_FILE = 'ft/test%03d.ft2';

type Health = Awaited<ReturnType<HttpDataProvider['health']>>;
type Metadata = Awaited<ReturnType<HttpDataProvider['openSpectrum']>>;
type Defaults = Awaited<ReturnType<HttpDataProvider['processingDefaults']>>;
type PanelForm = Parameters<HttpDataProvider['emitProcScript']>[0];
type Script = Awaited<ReturnType<HttpDataProvider['readComScript']>>;
type JobRequest = Parameters<HttpDataProvider['runJob']>[0];
type OnJobEvent = Parameters<HttpDataProvider['runJob']>[1];
type JobEvent = Parameters<OnJobEvent>[0];
type JobHandle = Awaited<ReturnType<HttpDataProvider['runJob']>>;
type JobInfo = JobHandle['job'];

/** What the page does for the panel. Both reject with a message to show. */
export interface ProcessingHost {
  process(form: ProcessingForm): Promise<void>;
  cancel(): Promise<void>;
}

const toPanel = ({ x, y }: ProcessingForm): PanelForm =>
  ({
    input: FID_FILE,
    output: FT_FILE,
    x,
    y,
    pseudo3d: true,
    exchangeYz: false,
    exchangeYa: false,
  }) as PanelForm;

/** The panel's values as resoFlow's form; the server checks them once more. */
function fromPanel(params: PanelForm): ProcessingForm {
  if (params.x.p0 === 'Auto') {
    throw new Error(
      'X P0 "Auto" is not available here. Enter a number, or choose Phase automatically in the form.',
    );
  }
  const other = params.z || params.a || params.xyPlane || params.extrap || params.resample;
  if (!params.y || !params.pseudo3d || params.exchangeYz || params.exchangeYa || other) {
    throw new Error('Only a series of planes can be processed here.');
  }
  return { x: params.x, y: params.y, pseudo3d: true } as ProcessingForm;
}

const refused = (what: string) => new Error(`${what} is not available here.`);

interface Job {
  info: JobInfo;
  emit: OnJobEvent;
  end: (event: JobEvent) => void;
  hasStarted: boolean;
  /** Where the next part of the log starts, and the start of a line that is not complete yet. */
  offset: number;
  rest: string;
}

export class ProcessingProvider extends RunSpectrumProvider {
  private readonly runUrl: string;
  private readonly host: ProcessingHost;
  private readonly form: ProcessingForm;
  private readonly onFormLoaded: () => void;
  /** What the panel takes for the text of its script; null before there is one. */
  private script: string | null;
  /** The values behind the texts made here: no other text can be written or run. */
  private readonly forms = new Map<string, ProcessingForm>();
  private job: Job | null = null;
  private following: Promise<void> = Promise.resolve();

  /**
   * @param form the values to start with
   * @param isResult whether the spectrum was made with exactly these
   * @param onFormLoaded called when the panel has the values, which it asks for with the FIDs
   */
  constructor(
    projectUuid: string,
    runUuid: string,
    host: ProcessingHost,
    form: ProcessingForm,
    isResult: boolean,
    onFormLoaded: () => void,
  ) {
    super(projectUuid, runUuid);
    this.runUrl = processingUrl(projectUuid, runUuid);
    this.host = host;
    this.form = form;
    this.onFormLoaded = onFormLoaded;
    this.script = isResult ? this.textFor(form) : null;
  }

  private textFor(form: ProcessingForm): string {
    const text = JSON.stringify(form, null, 2);
    this.forms.set(text, form);
    return text;
  }

  /** The server says "view" and stays so; the jobs of this panel are resoFlow's. */
  override async health(): Promise<Health> {
    return { ...(await super.health()), access: 'full', jobsUnsupported: null };
  }

  /** The panel knows the result by the name in its script. */
  override async openSpectrum(path: string): Promise<Metadata> {
    if (path !== FT_FILE) return super.openSpectrum(path);
    return { ...(await super.openSpectrum(SPECTRUM_FILE)), path: FT_FILE };
  }

  override async processingDefaults(): Promise<Defaults> {
    // The panel needs no other answer from the server, so it has the values by then.
    setTimeout(this.onFormLoaded, 0);
    return { params: toPanel(this.form), script: SCRIPT_FILE, notes: [], nus: null, resample: false };
  }

  override async emitProcScript(params: PanelForm): Promise<string> {
    return this.textFor(fromPanel(params));
  }

  override async parseProcScript(text: string): Promise<PanelForm | null> {
    const form = this.forms.get(text);
    return form ? toPanel(form) : null;
  }

  override async readComScript(path: string): Promise<Script> {
    if (path !== SCRIPT_FILE || this.script === null) {
      throw new HttpRequestError(404, path, 'There is no script yet.');
    }
    return { text: this.script, psStages: [] };
  }

  override async writeComScript(path: string, text: string): Promise<Script> {
    if (path !== SCRIPT_FILE || !this.forms.has(text)) throw refused('Editing scripts');
    this.script = text;
    return { text, psStages: [] };
  }

  override async patchComPs(): Promise<never> {
    throw refused('Editing scripts');
  }

  /** Execute: the page starts a job with the values, and `follow` hears how it goes. */
  override async runJob(request: JobRequest, onEvent: OnJobEvent): Promise<JobHandle> {
    const form = this.script === null ? undefined : this.forms.get(this.script);
    if (!('scriptPath' in request) || request.scriptPath !== SCRIPT_FILE || !form) {
      throw refused('Running other scripts');
    }
    await this.host.process(form);
    const info: JobInfo = {
      id: `${this.runUrl}#${Date.now()}`,
      state: 'running',
      scriptPath: SCRIPT_FILE,
      cwd: '',
      outputs: [FT_FILE],
      startedMs: Date.now(),
      finishedMs: null,
      exitCode: null,
      message: null,
    };
    onEvent({ kind: 'started' });
    const done = new Promise<JobEvent>((resolve) => {
      const end = (event: JobEvent) => {
        onEvent(event);
        resolve(event);
      };
      this.job = { info, emit: onEvent, end, hasStarted: false, offset: 0, rest: '' };
    });
    const cancel = async () => {
      await this.host.cancel();
      return info;
    };
    return { job: info, done, cancel };
  }

  override async listJobs(): Promise<JobInfo[]> {
    return this.job ? [this.job.info] : [];
  }

  /** Takes the run as the page last saw it; the page asks for it again while a job is going on. */
  follow(run: ProcessingRunDetail): Promise<void> {
    const { job } = this;
    if (!job) return Promise.resolve();
    // One after the other: each part of the log starts where the last one ended.
    this.following = this.following.then(async () => {
      if (this.job !== job) return;
      const isOver = !isActive(run);
      // Until the script has started, the log is still that of the stage before.
      job.hasStarted ||= run.status !== 'PENDING' && run.status !== 'CANCELLED';
      if (job.hasStarted) await this.readLog(job, isOver);
      if (!isOver) return;
      this.job = null;
      if (run.status === 'COMPLETED') job.end({ kind: 'finished', exitCode: 0 });
      else if (run.status === 'CANCELLED') job.end({ kind: 'cancelled' });
      else job.end({ kind: 'failed', message: run.error_message ?? 'The processing failed.' });
    });
    return this.following;
  }

  private async readLog(job: Job, toTheEnd: boolean): Promise<void> {
    try {
      let isMore = true;
      while (isMore) {
        const { data } = await api.get<{ text: string; next_offset: number }>(`${this.runUrl}/log`, {
          params: { offset: job.offset },
        });
        isMore = toTheEnd && data.next_offset > job.offset;
        if (data.next_offset !== job.offset) this.print(job, data.text);
        job.offset = data.next_offset;
      }
    } catch {
      // How the job ended counts more; the page's own Log tab has the text.
    }
    if (toTheEnd && job.rest) this.print(job, '\n');
  }

  private print(job: Job, text: string): void {
    const parts = (job.rest + text).replaceAll('\r\n', '\n').split(/([\r\n])/);
    job.rest = parts.pop() ?? '';
    for (let i = 0; i < parts.length; i += 2) {
      const [line, ending] = [parts[i], parts[i + 1]];
      // NMRPipe counts by writing over the same line, which moves the panel's progress bar.
      if (ending === '\n') job.emit({ kind: 'log', stream: 'stdout', line });
      else if (line) job.emit({ kind: 'progress', line });
    }
  }
}

const SHOWN: MenuCommand[] = ['procPanel', 'executeScript', 'cancelJob', 'toggleDock'];

/** As in the viewer, but for the panel, its job and the job's log. */
export const HIDDEN_WHILE_PROCESSING = HIDDEN_COMMANDS.filter((command) => !SHOWN.includes(command));
