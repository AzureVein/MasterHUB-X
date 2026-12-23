export const HTTP_METHODS = ['POST', 'GET', 'PUT', 'PATCH', 'DELETE'];

export interface HttpRequest { method: string; address: string; body: string }

/** Kept in one text: the method, the address and the content, one after another in lines. The same order is in `plan.rs`. */
export function readRequest(param = ''): HttpRequest {
  const [method, address = '', ...body] = param.split('\n');
  return { method: HTTP_METHODS.includes(method) ? method : HTTP_METHODS[0], address, body: body.join('\n') };
}

export const requestText = ({ method, address, body }: HttpRequest) => [method, address.replace(/[\r\n]/g, ''), body].join('\n');

/** The server alone, because the rest of the address may contain a secret. */
export const requestServer = (param?: string) => readRequest(param).address.trim().replace(/^\w+:\/\//, '').split(/[/?#]/)[0];
