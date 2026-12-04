import { Context, Schema, Service } from 'cordis';
import { MossMonitorConfig, MossMonitorPluginConfig, MossQuotaSnapshot } from './types';
export declare const MOSS_PROVIDER_ID = "moss-openai";
export declare const MOSS_PROVIDER_API: "openai-completions";
declare class MossMonitorService extends Service {
    config: MossMonitorPluginConfig;
    static inject: string[];
    private readonly snapshots;
    private readonly pollingDisposers;
    private readonly llmDisposers;
    constructor(ctx: Context, config: MossMonitorPluginConfig);
    start(): Promise<void>;
    stop(): Promise<void>;
    private primaryMonitor;
    private registerLlmProvider;
    private discoverModels;
    private startPolling;
    refreshOne(config: MossMonitorConfig): Promise<MossQuotaSnapshot>;
    refreshAll(): Promise<MossQuotaSnapshot[]>;
    listSnapshots(): MossQuotaSnapshot[];
    refreshSnapshot(id: string): Promise<MossQuotaSnapshot | null>;
}
export declare const Config: Schema<MossMonitorPluginConfig>;
export declare const name = "moss-monitor";
export declare function apply(ctx: Context, config: MossMonitorPluginConfig): void;
declare module 'cordis' {
    interface Context {
        mossMonitor: MossMonitorService;
    }
}
export {};
