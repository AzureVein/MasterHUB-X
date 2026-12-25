export const HTTP_METHODS = ['POST', 'GET', 'PUT', 'PATCH', 'DELETE'];

/** `headers` has one header in each line. */
export interface HttpRequest { method: string; headers: string; address: string; body: string }

/** Kept in one text: the method, the address and the content, one after another in lines. Headers follow the method, each after a tab. The same order is in `plan.rs`. */
export function readRequest(param = ''): HttpRequest {
  const [start, address = '', ...body] = param.split('\n');
  const [method, ...headers] = start.split('\t');
  return { method: HTTP_METHODS.includes(method) ? method : HTTP_METHODS[0], headers: headers.join('\n'), address, body: body.join('\n') };
}

export const requestText = ({ method, headers, address, body }: HttpRequest) => [[method, ...(headers ? headers.replace(/[\r\t]/g, '').split('\n') : [])].join('\t'), address.replace(/[\r\n]/g, ''), body].join('\n');

/** The server alone, because the rest of the address may contain a secret. */
export const requestServer = (param?: string) => readRequest(param).address.trim().replace(/^\w+:\/\//, '').split(/[/?#]/)[0];
