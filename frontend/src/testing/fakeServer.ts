import { AxiosError, AxiosHeaders } from 'axios';

/** A request the server refused, with its own explanation (`detail`), as axios reports it. */
export function refused(detail: unknown, status = 409): AxiosError {
  return new AxiosError('refused', String(status), undefined, undefined, {
    data: { detail },
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  });
}

/** FastAPI's answer to a form value that is not valid: a list, not a sentence. */
export const invalid = (field: string, message: string) =>
  refused([{ type: 'value_error', loc: ['body', field], msg: `Value error, ${message}` }], 422);

/**
 * Answers requests by the end of their path (query left out); the first match wins. An Error is
 * a refusal, a function is called on each request, and anything not listed is a 404.
 */
export function answers(routes: Record<string, unknown>) {
  return async (url: string, ...rest: unknown[]) => {
    const path = url.split('?')[0];
    const match = Object.keys(routes).find((end) => path.endsWith(end));
    const answer = match === undefined ? refused('Not found', 404) : routes[match];
    const data = typeof answer === 'function' ? await answer(url, ...rest) : answer;
    if (data instanceof Error) throw data;
    return { data };
  };
}
