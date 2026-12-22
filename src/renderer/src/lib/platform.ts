/**
 * The only place where the interface touches the desktop shell. Everything else is a plain web app,
 * so another shell (for example a mobile one) only has to provide an object of type `Api`.
 */
import type { Api } from '../../../preload'

export const platform = (window as unknown as { api: Api }).api
