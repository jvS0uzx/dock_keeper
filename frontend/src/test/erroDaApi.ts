import { ErroDaApi } from '../lib/api';

export const erroDaApi = (mensagem: string, status = 400): Error =>
  Object.assign(Object.create(ErroDaApi.prototype) as Error, { message: mensagem, status });
