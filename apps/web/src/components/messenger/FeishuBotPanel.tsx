import type {
  BotAssistantId,
  BotFeishuConnectionStatus,
  BotFeishuService,
  BotFeishuState,
  BotSnapshot,
} from "@t3tools/contracts";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  QrCodeIcon,
  RefreshCwIcon,
  SaveIcon,
  UnlinkIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { QRCodeSvg } from "../ui/qr-code";
import { useFlash } from "./messengerContext";
import type { BotSpaceConnection } from "./useBotSpace";

const STATUS_LABEL: Record<BotFeishuConnectionStatus, string> = {
  idle: "未连接",
  connecting: "连接中…",
  connected: "已连接",
  reconnecting: "重连中…",
  conflict: "已在其他设备连接",
  error: "连接失败",
};

const SERVICE_LABEL: Record<BotFeishuService, string> = { feishu: "飞书", lark: "Lark" };

export function feishuStateOf(
  snapshot: Pick<BotSnapshot, "feishu" | "feishuByAssistant"> | null | undefined,
  assistantId: BotAssistantId,
): BotFeishuState | undefined {
  if (!snapshot) return undefined;
  if (snapshot.feishuByAssistant !== undefined) {
    return snapshot.feishuByAssistant[assistantId];
  }
  return snapshot.feishu?.assistantId === assistantId ? snapshot.feishu : undefined;
}

export function feishuStatusSummary(feishu: BotFeishuState | undefined): string {
  if (!feishu || !feishu.configured) return "未配置";
  return STATUS_LABEL[feishu.status];
}

export function FeishuBotPanel(props: {
  readonly botSpace: BotSpaceConnection;
  readonly assistantId: BotAssistantId;
  readonly feishu: BotFeishuState | undefined;
}) {
  const { feishu, assistantId } = props;
  const flash = useFlash();
  const [service, setService] = useState<BotFeishuService>(feishu?.service ?? "feishu");
  const [appId, setAppId] = useState<string>(feishu?.appId ?? "");
  const [appSecret, setAppSecret] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const configured = feishu?.configured === true;
  const canConnect = appId.trim() !== "" && appSecret.trim() !== "";
  const registration = manual ? undefined : feishu?.registration;
  const userCode = registration?.userCode;
  const verificationUrl = registration?.verificationUrl;

  const run = async (request: Promise<string | null>, failure: string, done: string) => {
    setBusy(true);
    const err = await request;
    setBusy(false);
    flash(err === null ? done : `${failure}：${err}`);
    return err === null;
  };

  const handleConnect = async () => {
    const ok = await run(
      props.botSpace.command({
        type: "feishuConnect",
        service,
        appId: appId.trim(),
        appSecret: appSecret.trim(),
        assistantId,
      }),
      "连接失败",
      "已保存凭证并启动飞书长连接",
    );
    if (ok) setAppSecret("");
  };

  const handleDisconnect = async () => {
    const ok = await run(
      props.botSpace.command({ type: "feishuDisconnect", assistantId }),
      "解绑失败",
      "已解绑飞书机器人",
    );
    if (!ok) return;
    setAppId("");
    setAppSecret("");
    setManual(false);
  };

  const handleBeginRegistration = async () => {
    await run(
      props.botSpace.command({ type: "feishuRegistrationBegin", service, assistantId }),
      "发起扫码授权失败",
      "二维码已生成，请用飞书扫码",
    );
  };

  const handleCopyCode = async () => {
    if (userCode === undefined) return;
    await navigator.clipboard.writeText(userCode);
    setCopiedCode(userCode);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
      <div className="mx-section">飞书 / Lark 机器人</div>

      {configured ? (
        <>
          <div className="rounded-md border border-border bg-background/60 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">连接状态</span>
              <span className="text-muted-foreground">{feishuStatusSummary(feishu)}</span>
            </div>
            <div className="mt-2 flex flex-col gap-1 text-muted-foreground">
              <div>
                平台：{SERVICE_LABEL[feishu.service]} · App ID：
                <span className="font-mono">{feishu.appId}</span>
              </div>
              <div>
                主人绑定：
                {feishu.ownerOpenId ? (
                  <span className="font-mono">...{feishu.ownerOpenId.slice(-8)}</span>
                ) : (
                  <span>等待首次私聊认主（请在飞书给机器人发一条私聊消息）</span>
                )}
              </div>
            </div>
            {feishu.error && (
              <div className="mt-2 rounded bg-destructive/10 px-2 py-1.5 text-destructive">
                {feishu.error}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="mx-head-btn"
              data-on
              disabled={busy}
              onClick={() =>
                void run(
                  props.botSpace.command({ type: "feishuReconnect", assistantId }),
                  "重连失败",
                  "正在重新连接飞书…",
                )
              }
            >
              <RefreshCwIcon style={{ width: 13, height: 13 }} />
              重新连接
            </button>
            <button
              type="button"
              className="mx-head-btn"
              disabled={busy}
              onClick={() => void handleDisconnect()}
            >
              <UnlinkIcon style={{ width: 13, height: 13 }} />
              解绑机器人
            </button>
          </div>
          <div className="rounded-md border border-border/70 bg-muted/30 p-2.5 text-xs leading-relaxed text-muted-foreground">
            选择卡上的按钮需要应用订阅 <span className="font-mono">card.action.trigger</span>
            （扫码创建的应用要在飞书开放平台手动添加）；没有订阅时直接回复数字也可以。
          </div>
        </>
      ) : registration?.status === "pending" && userCode !== undefined && verificationUrl ? (
        <div className="flex flex-col items-center gap-3 rounded-md border border-border bg-background/60 p-4 text-xs">
          <QRCodeSvg
            value={verificationUrl}
            size={176}
            level="M"
            marginSize={2}
            title="飞书授权二维码"
          />
          <div className="text-muted-foreground">
            用{SERVICE_LABEL[registration.service]}扫一扫，或打开授权页后输入确认码
          </div>
          <div className="flex items-center gap-1 rounded-md border border-border bg-muted/40 pr-1 pl-3">
            <span className="font-mono text-lg font-semibold tracking-widest">{userCode}</span>
            <button
              type="button"
              className="mx-icon-btn"
              data-sm
              aria-label="复制确认码"
              onClick={() => void handleCopyCode()}
            >
              {copiedCode === userCode ? (
                <CheckIcon className="size-3.5" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
            </button>
          </div>
          <a
            className="mx-head-btn"
            data-on
            href={verificationUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ArrowUpRightIcon className="size-3.5" />
            打开{SERVICE_LABEL[registration.service]}授权页
          </a>
          <div className="text-muted-foreground">
            授权完成后会自动连接。二维码过期后可以重新生成。
          </div>
          <button
            type="button"
            className="mx-head-btn"
            disabled={busy}
            onClick={() =>
              void props.botSpace.command({ type: "feishuRegistrationCancel", assistantId })
            }
          >
            <XIcon style={{ width: 13, height: 13 }} />
            取消
          </button>
        </div>
      ) : registration ? (
        <div className="flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs">
          <div className="text-destructive">
            {registration.status === "expired" ? "二维码已过期" : "授权没有完成"}
          </div>
          {registration.error && <div className="text-muted-foreground">{registration.error}</div>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="mx-head-btn"
              data-on
              disabled={busy}
              onClick={() => void handleBeginRegistration()}
            >
              <RefreshCwIcon style={{ width: 13, height: 13 }} />
              重新生成
            </button>
            <button
              type="button"
              className="mx-head-btn"
              disabled={busy}
              onClick={() =>
                void props.botSpace.command({ type: "feishuRegistrationCancel", assistantId })
              }
            >
              <XIcon style={{ width: 13, height: 13 }} />
              取消
            </button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label className="text-xs text-muted-foreground">服务区域</label>
            <select
              className="h-8 rounded-md border border-border bg-background px-2 text-xs"
              value={service}
              onChange={(event) => setService(event.target.value as BotFeishuService)}
            >
              <option value="feishu">飞书（Feishu）</option>
              <option value="lark">Lark（国际版）</option>
            </select>
          </div>
          {!manual && (
            <>
              <button
                type="button"
                className="mx-head-btn"
                data-on
                disabled={busy}
                onClick={() => void handleBeginRegistration()}
              >
                <QrCodeIcon style={{ width: 14, height: 14 }} />
                {busy ? "正在生成…" : "生成二维码，扫码授权"}
              </button>
              <div className="rounded-md border border-border/70 bg-muted/30 p-2.5 text-xs leading-relaxed text-muted-foreground">
                用{SERVICE_LABEL[service]}
                扫一扫并确认，会自动创建一个企业自建应用并绑定到当前助手，不用手动填写 App ID 和
                Secret。
              </div>
              <button
                type="button"
                className="mx-head-btn self-start"
                onClick={() => setManual(true)}
              >
                已有应用，手动填写
              </button>
            </>
          )}
          {manual && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label className="text-xs text-muted-foreground">App ID</label>
                <input
                  className="h-8 rounded-md border border-border bg-background px-2.5 font-mono text-xs"
                  value={appId}
                  placeholder="cli_xxxxxxxxxxxxxxxx"
                  onChange={(event) => setAppId(event.target.value)}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label className="text-xs text-muted-foreground">App Secret</label>
                <input
                  type="password"
                  className="h-8 rounded-md border border-border bg-background px-2.5 font-mono text-xs"
                  value={appSecret}
                  placeholder="输入应用 App Secret"
                  onChange={(event) => setAppSecret(event.target.value)}
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="mx-head-btn"
                  data-on
                  disabled={!canConnect || busy}
                  onClick={() => void handleConnect()}
                >
                  <SaveIcon style={{ width: 13, height: 13 }} />
                  {busy ? "连接中…" : "保存并连接"}
                </button>
                <button type="button" className="mx-head-btn" onClick={() => setManual(false)}>
                  改用扫码授权
                </button>
              </div>
              <div className="rounded-md border border-border/70 bg-muted/30 p-2.5 text-xs leading-relaxed text-muted-foreground">
                在飞书开放平台创建企业自建应用 →
                开启「机器人」→「事件与回调」选择「使用长连接接收事件」并订阅{" "}
                <span className="font-mono">im.message.receive_v1</span> →
                发布版本。连接后第一个发私聊的人自动成为主人，发 !stop 可停止当前轮次。
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
