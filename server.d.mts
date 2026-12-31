import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Film, Line, Source } from './src/library.ts'

export type ServerFilm = Film & { lines: Line[] }

export interface RawCmsItem {
  vod_id?: string | number
  vod_name?: string
  type_name?: string
  vod_area?: string
  vod_year?: string | number
  vod_pic?: string
  vod_content?: string
  vod_actor?: string
  vod_director?: string
  vod_douban_id?: string | number
  vod_play_from?: string
  vod_play_url?: string
}

export interface SourceConfig extends Source {
  url: string
  backup?: string
  subscribed?: boolean
}

export interface PingResult {
  id: string
  name: string
  ok: boolean
  ms: number
  total?: number
  error?: string
}

export function library(paths: string[]): ServerFilm[]
export function convert(row: RawCmsItem, source: { id: string; name: string }): ServerFilm
export function parseSources(config: unknown): SourceConfig[]
export function sources(): Promise<SourceConfig[]>
export function subscriptionSources(imported: Array<{key:string, url:string, backup?:string}>): SourceConfig[]
export function withBackup<T>(source:{url:string,backup?:string}, request:(address:string,timeout:number)=>Promise<T>):Promise<T>
export function pingSource(source: SourceConfig): Promise<PingResult>
export function search(source: SourceConfig, q: string, opts?: { fresh?: boolean }): Promise<ServerFilm[]>
export function api(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void>
export function serve(distDir?: string, password?: string, tls?: import('node:https').ServerOptions): Server
export function clearSearchCache(): void
export function browse(source: SourceConfig, kind?: string, page?: number, offset?: number, genre?: string): Promise<{items: ServerFilm[], more:boolean, options:string[]}>
