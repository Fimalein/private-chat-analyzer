"use client";

import { useEffect, useMemo, useState } from "react";
import { DOCK_ALERT, DOCK_BUTTON, DOCK_PRIMARY, DOCK_WARN } from "@/components/action-dock";
import { BodyPortal } from "@/components/BodyPortal";
import { ObserverComparisonPanel } from "@/components/ObserverComparisonPanel";
import { useChat } from "@/components/ChatProvider";
import { useLocale } from "@/components/LocaleProvider";
import { createChatStoryZip } from "@/lib/export/zip-pack";
import {
  auditPreparedExport,
  ExportBlockedError,
  prepareExportMessages,
  type ChatGptExportDateMode,
  type ChatGptExportFile,
  type ObserverExportVariant,
} from "@/lib/export/chatgpt-pack";
import { auditUnmaskedSecrets, ExportTooLargeError, SecretExportBlockedError } from "@/lib/privacy/secret-guard";
import {
  localHandoffContextId,
  selectChatExportScope,
  type ChatExportScope,
  type RecentExportCount,
} from "@/lib/export/chat-export-scope";
import {
  approveStandardHandoff,
  previewStandardHandoff,
  standardHandoffSnapshot,
  StandardHandoffBlockedError,
  type StandardHandoffPreview,
} from "@/lib/export/reviewed-chatgpt-handoff";
import { reviewEffort } from "@/lib/export/review-effort";
import { detailReviewHints, participantNameHints } from "@/lib/export/review-notices";
import { applyEntityMappings } from "@/lib/privacy/entity-map";
import type { EntityMapping } from "@/lib/privacy/types";
import {
  isMaskTermMapping,
  maskTermMappings,
  MaskTermSurvivedError,
  suggestMaskCandidates,
  type MaskTermKind,
} from "@/lib/privacy/mask-terms";

function downloadZip(files: readonly ChatGptExportFile[], variant: ObserverExportVariant = "standard") {
  const zip = createChatStoryZip(files);
  const blob = new Blob([zip.buffer as ArrayBuffer], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = variant === "standard" ? "ChatStory_analysis_pack.zip" : `ChatStory_analysis_pack_${variant}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Random non-zero shift of up to ±520 weeks; sign and size are drawn separately. */
function randomWeekShift() {
  const values = new Uint32Array(2);
  window.crypto.getRandomValues(values);
  const magnitude = (values[0] % 520) + 1;
  return values[1] % 2 === 0 ? magnitude : -magnitude;
}

export function ChatGptExportLauncher() {
  const {
    dashboards, activeId, activePrivacyMappings, setPrivacyMappings,
    maskWordsSaving, setMaskWordsSaving, activeRestoredMaskWords,
  } = useChat();
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [maskInput, setMaskInput] = useState("");
  const [maskKind, setMaskKind] = useState<MaskTermKind>("person");
  const [survivingTerms, setSurvivingTerms] = useState<readonly string[]>([]);
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error" | "too_large" | "mask_survived" | "secret_blocked">(
    "idle",
  );
  const [dateModeKind, setDateModeKind] = useState<
    ChatGptExportDateMode["mode"]
  >("relative_day");
  const [weekShift, setWeekShift] = useState(52);
  const [intendedReceiver, setIntendedReceiver] = useState<"temporary" | "regular" | "other">("temporary");
  const [providerAcknowledged, setProviderAcknowledged] = useState(false);
  const [reviewPreview, setReviewPreview] = useState<StandardHandoffPreview | null>(null);
  // The exact mappings array the preview was built from. Mappings changed and
  // changed back elsewhere (Privacy Review) are a new array, so an earlier
  // approval can never come back without a fresh preview.
  const [previewMappings, setPreviewMappings] = useState<readonly EntityMapping[] | null>(null);
  const [reviewedFileNames, setReviewedFileNames] = useState<string[]>([]);
  const [reviewFileIndex, setReviewFileIndex] = useState(0);
  const [reviewExpanded, setReviewExpanded] = useState(false);
  const [approvalEnabled, setApprovalEnabled] = useState(false);
  const [observerVariant, setObserverVariant] = useState<ObserverExportVariant>("standard");
  const [reviewGeneration, setReviewGeneration] = useState(0);
  const [scopeMode, setScopeMode] = useState<ChatExportScope["mode"]>("recent");
  const [recentCount, setRecentCount] = useState<RecentExportCount>(25);
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const active = dashboards.find((board) => board.id === activeId);
  const exportScope: ChatExportScope = scopeMode === "recent"
    ? { mode: "recent", count: recentCount }
    : scopeMode === "dates"
      ? { mode: "dates", startDate: rangeStart, endDate: rangeEnd }
      : { mode: "all" };
  const selectedMessages = useMemo(() => {
    if (!active || active.kind === "default") return [];
    try { return selectChatExportScope(active.messages, exportScope); }
    catch { return []; } // Invalid date/empty selection: fail closed.
  }, [active, scopeMode, recentCount, rangeStart, rangeEnd]);
  const prepared = useMemo(
    () => prepareExportMessages(selectedMessages, activePrivacyMappings),
    [selectedMessages, activePrivacyMappings],
  );
  const audit = useMemo(() => auditPreparedExport(prepared), [prepared]);
  const secretAudit = useMemo(() => {
    try { return auditUnmaskedSecrets(selectedMessages, prepared); }
    catch { return { unmasked: 1 }; } // Fail closed on oversized/uninspectable input.
  }, [selectedMessages, prepared]);

  const detailHints = useMemo(() => detailReviewHints(prepared), [prepared]);
  // Every participant of the imported chat, including one with no message in
  // the selected scope, so their name is still pseudonymized when mentioned.
  const participantNames = useMemo(() => {
    const names = new Set<string>();
    if (active && active.kind !== "default") {
      for (const message of active.messages) {
        if (message.type === "system") continue;
        names.add(message.senderName);
        names.add(message.senderId);
      }
    }
    return [...names].filter(Boolean).sort();
  }, [active]);
  const mappedParticipantNames = useMemo(
    () => participantNames.map(name => applyEntityMappings(name, activePrivacyMappings)),
    [participantNames, activePrivacyMappings],
  );
  const nameHints = useMemo(
    () => participantNameHints(prepared, mappedParticipantNames),
    [prepared, mappedParticipantNames],
  );
  // Candidates only while the dialog is open, from the latest 3,000 selected messages.
  const maskCandidates = useMemo(
    () => open ? suggestMaskCandidates(prepared.slice(-3000), activePrivacyMappings) : [],
    [open, prepared, activePrivacyMappings],
  );
  const maskGroups = useMemo(() => {
    const groups = new Map<string, string>();
    for (const mapping of activePrivacyMappings) {
      if (isMaskTermMapping(mapping) && !groups.has(mapping.replacement)) groups.set(mapping.replacement, mapping.source);
    }
    return [...groups.entries()].map(([replacement, source]) => ({ replacement, source }));
  }, [activePrivacyMappings]);
  // The approval snapshot serializes the whole imported transcript. Compute it
  // only when its inputs change, not on every click (large histories lag).
  const dashboardId = useMemo(
    () => active ? localHandoffContextId(active.id, active.messages, exportScope) : "",
    // exportScope is rebuilt each render from these primitive fields.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, scopeMode, recentCount, rangeStart, rangeEnd],
  );
  const selectedDateMode = useMemo<ChatGptExportDateMode>(() =>
    dateModeKind === "shift_weeks"
      ? { mode: "shift_weeks", weeks: weekShift }
      : dateModeKind === "relative_day"
        ? { mode: "relative_day" }
        : { mode: "exact" },
  [dateModeKind, weekShift]);
  const currentSnapshot = useMemo(() => standardHandoffSnapshot(
    selectedMessages, activePrivacyMappings, selectedDateMode, intendedReceiver, dashboardId, observerVariant, participantNames,
  ), [selectedMessages, activePrivacyMappings, selectedDateMode, intendedReceiver, dashboardId, observerVariant, participantNames]);

  // While this dialog is open, the action dock behind it must not be operable
  // by keyboard either (it could open Privacy Review underneath).
  useEffect(() => {
    if (!open) return;
    const dock = document.querySelector("[data-action-dock]");
    dock?.setAttribute("inert", "");
    return () => dock?.removeAttribute("inert");
  }, [open]);

  if (!active || active.kind === "default" || active.messages.length === 0) return null;
  const activeMessages = selectedMessages;
  const scopeValid = selectedMessages.length > 0;

  const shiftValid =
    dateModeKind !== "shift_weeks" ||
    (Number.isSafeInteger(weekShift) &&
      weekShift !== 0 &&
      Math.abs(weekShift) <= 5200);

  const text =
    locale === "ja"
      ? {
          launch: "ChatGPT用に書き出す",
          launchShort: "ChatGPT用",
          title: "ChatGPT分析用ファイル",
          local: "ファイルはこのブラウザ内で作成します。",
          close: "閉じる",
          high: "未処理の高リスク識別情報",
          secrets: "認証情報が残っています。共有前に端末内で削除またはマスキングしてください。このブロックは解除できません。",
          medium: "未処理の中リスク識別情報",
          blocked: "高リスクの識別情報が匿名化または削除されるまで書き出せません。「プライバシー確認」を完了してください。",
          warning: "中リスク情報は自動的に書き出しを停止しません。URL、IPアドレス、郵便番号、長い識別番号などから個人を特定できないか確認してください。",
          ready: "現在のマスキング設定適用後、対応する高リスクの構造化識別情報は検出されませんでした。",
          rangeTitle: "共有するメッセージの範囲",
          recentOption: "最新のメッセージ",
          recentCount: "件数",
          datesOption: "日付で指定（両端を含む）",
          startDate: "開始日",
          endDate: "終了日",
          allOption: "読み込んだ全件（明示的な選択が必要）",
          rangeCount: "対象メッセージ数",
          rangeInvalid: "日付が不正か、対象メッセージがありません。書き出しできません。",
          rangeCaution: "選択したメッセージだけが書き出しとプライバシー検査の対象です。全件は初期選択されません。前後の文脈が評価に影響する可能性があります。",
          datePrivacy: "日時の扱い",
          exactTitle: "元の日時を維持",
          exactBody: "時系列の精度を保てますが、実際の日付が書き出されます。",
          shiftTitle: "週単位で日付を移動",
          shiftBody: "すべての日時を同じ週数だけ移動します。順序・曜日・経過時間を保ち、移動量自体は出力しません。移動量はランダムに選ばれますが、実際の日付が1つ分かると移動量も分かります。",
          relativeTitle: "相対日付と時刻",
          relativeBody: "日付を DAY_0001、DAY_0002 などに置き換えます。時刻と時間間隔は保持します。",
          weeks: "移動する週数",
          random: "ランダム",
          invalidShift: "-5200〜5200の間で、0以外の整数週を指定してください。",
          explicit: "初期設定は相対日付です。必要な場合のみ元の日時へ変更できます。選んだ方式は出力ファイルに記録されます。", 
          contents: "出力ファイル",
          export: "承認済みZIPを保存（外部送信なし）",
          share: "端末の共有メニュー",
          working: "生成中…",
          done: "共有が完了したか、ZIP保存を開始しました。ブラウザのダウンロードを確認してください。",
          error: "書き出しに失敗しました。ファイルは共有されていません。",
          caveat: "自動検出は完全な匿名化を保証しません。名前・場所・日時・会話の内容から人物が分かる場合があります。必ず目視確認してください。",
          mediaCaveat: "画像・動画・スタンプの画像そのもの、通話音声、リンク先のプレビュー、未対応の添付ファイルは取り込み・検査していません。出力されるのは取り込めた文字列や種類・通話時間などの情報だけです。Telegram・Metaの添付ファイル・連絡先・位置情報・投票などは「[File attachment: not imported]」のような置き換え表示になり、中身は含まれません。LINEはトーク履歴に書かれた文字（[位置情報]、[連絡先] などのタグとその後ろの文字）をそのまま出力します。種類の表示は目安です（例：Metaのボイスメッセージは動画として表示）。", 
          providerTitle: "共有先を選択（アプリから自動送信しません）",
          providerTemporary: "ChatGPT 一時チャット",
          providerRegular: "ChatGPT 通常チャット",
          providerOther: "その他の共有先／共有メニュー",
          providerTemporaryNote: "送信を選んだ場合、OpenAIが内容を受信します。一時チャットはモデルの改善に使われず、安全管理のため最大30日保持される場合があります。一時チャットでもパーソナライズをオンにすると既存のメモリやカスタム指示が参照され得ます。第三者として中立的な評価を依頼する場合は、パーソナライズなしの新しい一時チャットを選んでください。このアプリでは実際のモードや設定を確認できません。",
          providerRegularNote: "送信を選んだ場合、OpenAIが内容を受信します。学習に利用されたくない場合はChatGPTのデータコントロールで「すべての人のためにモデルを改善する」をオフにしてください。通常チャットは削除するまで履歴に残ります。",
          providerOtherNote: "共有先のデータ利用・保存期間・学習方針は異なる場合があります。送信前にご確認ください。",
          providerAck: "ダウンロードは端末内の操作ですが、手動で共有すると選択した共有先にファイルの内容が渡ることを理解しました。このアプリは共有先のプライバシー設定を管理できません。",
          previewStart: "4ファイルの全文プレビューを作成",
          previewInfo: "各ファイルを開いて端末内で全文を確認し、個別に承認してください。プレビューだけではダウンロードや送信は行いません。",
          reviewThis: "このファイルの全文を確認しました",
          fullscreen: "全画面で確認",
          nameHint: (full: number, partial: number) =>
            `本文中の参加者の表示名（${full}件のメッセージ）は、送信者と同じ PERSON_A / PERSON_B に置き換えて書き出します。` +
            (partial > 0 ? `名前の一部（名字・名前だけなど）が残っているメッセージが${partial}件あります。` : "") +
            "あだ名や呼び方は検出できないので、プレビューで確認してください。",
          tooLarge: "選択範囲が大きすぎて、端末内で安全に検査できません（書き出しを止めました）。「最新のメッセージ」や日付指定で範囲を狭めてください。",
          maskTitle: "マスクしたい言葉（あだ名・人の名前・場所・学校・会社など）",
          maskSave: "この端末に保存する（同じ相手との会話を読み込むと自動で復元）",
          maskSaveNote: "保存先はこのブラウザだけで、外部には送りません。ただ、この端末を使える人は保存した言葉を見られます。オフにすると、この端末に保存した言葉はすべて削除されます。",
          maskRestored: (n: number) => `前回この相手で登録した言葉を${n}件読み込みました。`,
          maskInfo: "登録した言葉は4ファイルの中で NAME_1・PLACE_1 などに置き換わります。ひらがな/カタカナ・大文字/小文字の表記ゆれも一緒に登録します。登録した一覧は書き出しません。",
          maskPlaceholder: "例：たっくん、〇〇高校",
          maskAdd: "追加",
          maskKinds: { person: "人の名前・あだ名", location: "場所", school: "学校", company: "会社・お店", other: "その他" },
          maskRemove: "削除",
          maskCandidates: "候補（〇〇さん・くん等の形から。押すと人の名前として登録）",
          maskSurvived: (terms: string) => `登録した言葉が、別の表記（半角カナなど）で残っているため止めました：${terms}。プレビュー作成前に、その表記もそのまま登録してください。`,
          detailHint: (location: number, contact: number) =>
            `選択範囲に位置情報らしきメッセージが${location}件、連絡先らしきメッセージが${contact}件あります。LINEはタグ（[位置情報]、[連絡先]）のあとに地名・住所・地図URL・名前を書き出す場合があります（形式は未確認）。プレビューで確認し、不要ならマスキングするか範囲を変えてください。`,
          exitFullscreen: "全画面を閉じる",
          lines: "行",
          characters: "文字",
          longWarning: "このファイルは長いため、全文を目で確認するのは大変です。確認しきれない場合は、範囲を「最新のメッセージ」や日付指定で狭めてから再作成してください。",
          reviewCount: "確認済みのファイル",
          authorize: "この4ファイルの内容を承認する",
          approved: "確認済みのファイルを承認しました。共有直前に同一内容であることを再検証します。",
          stale: "元データ、マスキング、日時設定または共有先が変わりました。プレビューを再作成して確認してください。",
          previewError: "プレビュー／承認に失敗しました。残っている識別情報と選択範囲を確認してください。",
        }
      : locale === "en"
      ? {
          launch: "Export for ChatGPT",
          launchShort: "ChatGPT",
          title: "ChatGPT analysis pack",
          local: "The pack is generated locally in this browser.",
          close: "Close",
          high: "High-risk identifiers remaining",
          secrets: "Authentication secrets remain: remove or mask them locally before sharing. This block cannot be overridden.",
          medium: "Medium-risk identifiers remaining",
          blocked:
            "Export is blocked until high-risk identifiers are pseudonymized or redacted in Privacy review.",
          warning:
            "Medium-risk items do not block export. Review them if URLs, IP addresses, postal codes, or long IDs could identify someone.",
          ready:
            "No structured high-risk identifiers were found after applying the current privacy mappings.",
          rangeTitle: "Choose messages to share",
          recentOption: "Most recent messages",
          recentCount: "Messages",
          datesOption: "Local calendar date range (inclusive)",
          startDate: "From",
          endDate: "Through",
          allOption: "Entire imported transcript — explicit choice",
          rangeCount: "Selected messages",
          rangeInvalid: "No messages in this range or invalid dates. Nothing can be exported.",
          rangeCaution: "Only the selected messages enter export and privacy scans. Older messages can contain additional context; the full imported transcript is never selected by default.",
          datePrivacy: "Date privacy",
          exactTitle: "Keep exact timestamps",
          exactBody:
            "Preserves original calendar dates for precise chronology; select explicitly when necessary.",
          shiftTitle: "Shift by whole weeks",
          shiftBody:
            "Moves every timestamp by the same whole-week offset. Ordering, weekdays, and intervals are preserved. The offset itself is not exported. It is chosen at random, but one known real date reveals it.",
          relativeTitle: "Relative day + local clock",
          relativeBody:
            "Replaces calendar dates with DAY_0001, DAY_0002, and so on while keeping local clock time and elapsed durations.",
          weeks: "Week offset",
          random: "Randomize",
          invalidShift: "Use a non-zero whole number of weeks between -5200 and 5200.",
          explicit:
            "Relative days are selected by default. Keep exact timestamps only if needed; the selected date mode is recorded in every export pack.",
          contents: "Files",
          export: "Save approved ZIP locally",
          share: "Device share menu",
          working: "Generating…",
          done: "Sharing finished or ZIP download started. Check browser downloads.",
          error: "Export failed. Nothing was shared.",
          caveat:
            "Detection is not a guarantee of complete anonymization. Names, places, dates, and contextual clues may still need manual review.",
          mediaCaveat: "Image/video/sticker media, call audio, rich link previews, and unsupported attachments are not imported or scanned. Only available text, placeholders, and metadata are exported. For Telegram and Meta, file attachments, contact cards, locations and polls appear only as placeholders such as [File attachment: not imported], without their details. For LINE, the text LINE wrote (tags such as [位置情報] or [連絡先] and anything after them) is exported as-is. Type labels are approximate (for example, Meta voice messages are labeled video).",
          providerTitle: "Intended recipient (the app does not send files automatically)",
          providerTemporary: "ChatGPT Temporary Chat",
          providerRegular: "ChatGPT regular chat",
          providerOther: "Other recipient / native share target",
          providerTemporaryNote: "OpenAI receives the content if you choose to send it. Temporary Chats are not used to improve models while temporary and may be retained for up to 30 days for safety. Personalized temporary chats may use existing memory and custom instructions. For a blind observer assessment, start a new unpersonalized temporary chat. This app cannot verify your mode or settings.",
          providerRegularNote: "OpenAI receives the content if you choose to send it. Turn off 'Improve the model for everyone' in ChatGPT Data Controls if training is unwanted. Regular chats stay in account history until deleted.",
          providerOtherNote: "The receiving app's data use, retention, and training policies may differ. Review them before selecting a destination.",
          providerAck: "I understand that downloading is local but manually sharing these files exposes their content to my selected recipient. This app cannot enforce recipient privacy settings.",
          previewStart: "Generate local preview of 4 exact files",
          previewInfo: "Open each file, inspect its full content locally, and confirm each file. No file is transferred or downloaded by preview.",
          reviewThis: "I reviewed the entire selected file",
          fullscreen: "Full-screen review",
          nameHint: (full: number, partial: number) =>
            `Participant display names in message text (${full} message(s)) are exported as the same PERSON_A / PERSON_B labels as the speakers. ` +
            (partial > 0 ? `${partial} message(s) still contain part of a name (for example a first name alone). ` : "") +
            "Nicknames are not detected, so check the preview.",
          tooLarge: "The selection is too large to inspect safely on this device, so export was stopped. Narrow the scope (most recent messages or a date range).",
          maskTitle: "Words to mask (nicknames, names, places, schools, companies)",
          maskSave: "Save on this device (restored when you import a chat with the same people)",
          maskSaveNote: "Saved only in this browser and never sent anywhere, but anyone who can use this device can see the saved words. Turning this off deletes every saved word on this device.",
          maskRestored: (n: number) => `Restored ${n} word(s) you registered for this chat before.`,
          maskInfo: "Registered words become NAME_1, PLACE_1 and so on in all four files. Kana and letter-case variants are registered too. The list itself is never exported.",
          maskPlaceholder: "e.g. a nickname or a school",
          maskAdd: "Add",
          maskKinds: { person: "Name / nickname", location: "Place", school: "School", company: "Company / shop", other: "Other" },
          maskRemove: "Remove",
          maskCandidates: "Suggestions (words before さん/くん etc.; tap to add as a name)",
          maskSurvived: (terms: string) => `Stopped because a registered word survives in another spelling (for example half-width kana): ${terms}. Register that spelling as well before generating the preview.`,
          detailHint: (location: number, contact: number) =>
            `The selection has ${location} location-like and ${contact} contact-like message(s). LINE may write a place name, address, map link or person name after tags such as [位置情報] / [Location] or [連絡先] / [Contact] (format not verified). Check them in the preview, and mask them or change the scope if they are not needed.`,
          exitFullscreen: "Exit full screen",
          lines: "lines",
          characters: "characters",
          longWarning: "This file is long, so reading every line is hard. If you cannot review all of it, narrow the scope (most recent messages or a date range) and generate a new preview.",
          reviewCount: "Files confirmed",
          authorize: "Approve these 4 exact files",
          approved: "Reviewed files approved. Export rechecks the exact output before sharing.",
          stale: "The source, mappings, date mode or intended recipient changed. Generate and review a new preview.",
          previewError: "Preview/review failed: remove remaining sensitive information or revisit the selection.",
        }
      : {
          launch: "ChatGPT 匯出",
          launchShort: "ChatGPT",
          title: "ChatGPT 分析套件",
          local: "套件只在此瀏覽器內產生。",
          close: "關閉",
          high: "仍有高風險識別資訊",
          secrets: "仍有認證秘密資料，請先在本機刪除或遮蔽。這項限制不可略過。",
          medium: "仍有中風險識別資訊",
          blocked: "高風險資訊完成假名化或遮蔽前，匯出會被阻止。請先使用隱私檢查。",
          warning: "中風險項目不會阻止匯出；若 URL、IP、郵遞區號或長 ID 可能識別個人，請先檢查。",
          ready: "套用目前的隱私規則後，未偵測到結構化高風險識別資訊。",
          rangeTitle: "選擇要分享的訊息範圍",
          recentOption: "最近的訊息",
          recentCount: "訊息筆數",
          datesOption: "按本地日期範圍（含首尾）",
          startDate: "從",
          endDate: "至",
          allOption: "整份已匯入對話（必須主動選擇）",
          rangeCount: "已選擇訊息",
          rangeInvalid: "日期無效或範圍內沒有訊息，禁止匯出。",
          rangeCaution: "只有選定訊息會進入分享與隱私掃描；全部訊息並非預設選項，其他內容可能影響分析。",
          datePrivacy: "日期隱私",
          exactTitle: "保留精確時間",
          exactBody: "保留原始日期以便精確分析時間順序；只有明確選擇此模式才會使用。",
          shiftTitle: "整週平移",
          shiftBody: "所有時間套用相同的整週位移；順序、星期與時間間隔保持不變，位移量不會寫入匯出檔。位移量為隨機選擇，但只要知道一個真實日期就能推算出位移量。",
          relativeTitle: "相對日 + 本地時間",
          relativeBody: "將日曆日期替換為 DAY_0001、DAY_0002…，保留本地時鐘與經過時間。",
          weeks: "週數位移",
          random: "隨機",
          invalidShift: "請使用 -5200 到 5200 之間、非 0 的整數週數。",
          explicit: "預設使用相對日期；只有需要時才選擇原始時間。所選模式會記錄在每份匯出套件中。", 
          contents: "檔案",
          export: "儲存核准的 ZIP（僅本機）",
          share: "裝置分享選單",
          working: "產生中…",
          done: "已完成分享或啟動 ZIP 下載，請檢查瀏覽器下載。",
          error: "匯出失敗，沒有分享任何資料。",
          caveat: "偵測不到不等於完全匿名。姓名、地點、日期與上下文線索仍可能需要人工檢查。",
          mediaCaveat: "圖片、影片、貼圖原檔、通話音訊、連結預覽與未支援的附件均未匯入或掃描。只匯出可用的文字、占位文字與中繼資料。Telegram 與 Meta 的附件、聯絡人、位置與投票只會以 [File attachment: not imported] 等占位文字呈現，不含內容。LINE 則會原樣匯出聊天記錄中的文字（[位置情報]、[連絡先] 等標籤及其後的內容）。訊息類型僅供參考（例如 Meta 語音訊息會標示為影片）。", 
          providerTitle: "預定收件方（本工具不會自動傳送）",
          providerTemporary: "ChatGPT 臨時對話",
          providerRegular: "ChatGPT 一般對話",
          providerOther: "其他服務／系統分享目標",
          providerTemporaryNote: "若你選擇送出，OpenAI 會收到內容。臨時對話在維持臨時狀態時不會用於改進模型，安全用途可能保留最長 30 天。個人化臨時對話仍可能使用既有記憶及自訂指示；若需要中立第三方分析，請建立不使用個人化的新臨時對話。本工具無法查驗實際模式或設定。",
          providerRegularNote: "若你選擇送出，OpenAI 會收到內容。如不想用於訓練，請先在資料控制關閉「為所有人改善模型」。一般對話會留在帳戶記錄中直到刪除。",
          providerOtherNote: "其他接收服務的資料使用、保留與模型訓練規則可能不同，請在分享前確認。",
          providerAck: "我了解本機下載不代表外部傳送；自行分享檔案會讓接收方取得內容，而本工具無法替我設定接收方的隱私選項。",
          previewStart: "產生 4 份完整檔案的本機預覽",
          previewInfo: "逐份開啟並檢查完整內容，再分別確認。本機預覽不會下載或傳送檔案。",
          reviewThis: "我已檢查此檔案的全部內容",
          fullscreen: "全螢幕檢查",
          nameHint: (full: number, partial: number) =>
            `訊息內文中的參與者顯示名稱（${full} 則）會以與發送者相同的 PERSON_A / PERSON_B 匯出。` +
            (partial > 0 ? `仍有 ${partial} 則訊息含有部分姓名（例如只有名字）。` : "") +
            "無法偵測暱稱，請在預覽中確認。",
          tooLarge: "選取範圍過大，無法在本機安全檢查，已停止匯出。請縮小範圍（最近的訊息或日期範圍）。",
          maskTitle: "要遮蔽的詞（暱稱、人名、地點、學校、公司等）",
          maskSave: "儲存在此裝置（匯入同一對象的對話時自動還原）",
          maskSaveNote: "只儲存在此瀏覽器，不會傳送到外部；但能使用此裝置的人可以看到已儲存的詞。關閉後會刪除此裝置上所有已儲存的詞。",
          maskRestored: (n: number) => `已還原先前為此對話登錄的 ${n} 個詞。`,
          maskInfo: "登錄的詞會在4個檔案中替換為 NAME_1、PLACE_1 等。平假名/片假名、大小寫的變體也會一併登錄。登錄清單本身不會匯出。",
          maskPlaceholder: "例：暱稱、學校名稱",
          maskAdd: "新增",
          maskKinds: { person: "人名・暱稱", location: "地點", school: "學校", company: "公司・店家", other: "其他" },
          maskRemove: "刪除",
          maskCandidates: "建議（從〇〇さん・くん等形式找出；點選即登錄為人名）",
          maskSurvived: (terms: string) => `已登錄的詞以其他寫法（如半形片假名）殘留，已停止：${terms}。請在產生預覽前也登錄該寫法。`,
          detailHint: (location: number, contact: number) =>
            `選取範圍內有 ${location} 則疑似位置資訊、${contact} 則疑似聯絡人訊息。LINE 可能在 [位置情報] / [Location] 或 [連絡先] / [Contact] 等標籤後寫出地名、地址、地圖連結或姓名（格式未經確認）。請在預覽中確認，不需要時請遮蔽或調整範圍。`,
          exitFullscreen: "關閉全螢幕",
          lines: "行",
          characters: "字",
          longWarning: "此檔案很長，逐行檢查並不容易。若無法全部檢查，請縮小範圍（最近的訊息或日期範圍）後重新產生預覽。",
          reviewCount: "已確認檔案",
          authorize: "核准這 4 份完全一致的檔案",
          approved: "已核准檔案；正式分享前會重新產生並核對內容。",
          stale: "原文、遮蔽規則、日期或收件方有變更，請重新產生預覽並確認。",
          previewError: "預覽／審核失敗，請再確認敏感資訊及檔案內容。",
        };

  const validPreview = reviewPreview?.snapshot === currentSnapshot && previewMappings === activePrivacyMappings
    ? reviewPreview
    : null;
  const currentEffort = reviewEffort(validPreview?.files[reviewFileIndex]?.content ?? "");
  const filesReviewed = Boolean(validPreview &&
    validPreview.files.length === 4 &&
    validPreview.files.every(file => reviewedFileNames.includes(file.name)) &&
    reviewedFileNames.length === 4);
  const canShare = Boolean(approvalEnabled && filesReviewed && providerAcknowledged &&
    shiftValid && scopeValid && audit.highRisk.length === 0 && secretAudit.unmasked === 0 &&
    status !== "working");

  function resetReview() {
    setReviewGeneration(current => current + 1);
    setReviewPreview(null);
    setPreviewMappings(null);
    setReviewedFileNames([]);
    setReviewFileIndex(0);
    setReviewExpanded(false);
    setApprovalEnabled(false);
    setStatus("idle");
  }

  function generatePreview() {
    resetReview();
    if (!shiftValid || !scopeValid || audit.highRisk.length > 0 || secretAudit.unmasked > 0) {
      setStatus("error");
      return;
    }
    try {
      const next = previewStandardHandoff(
        activeMessages, activePrivacyMappings, selectedDateMode, intendedReceiver, dashboardId, observerVariant, participantNames,
      );
      setReviewPreview(next);
      setPreviewMappings(activePrivacyMappings);
    } catch (error) {
      // Raw chats/failed matches must never be written to console or telemetry.
      if (error instanceof MaskTermSurvivedError) {
        setSurvivingTerms(error.terms);
        setStatus("mask_survived");
        return;
      }
      setStatus(error instanceof ExportTooLargeError ? "too_large"
        : error instanceof SecretExportBlockedError ? "secret_blocked" : "error");
    }
  }

  function addMaskTerm(term: string, kind: MaskTermKind) {
    if (!active) return;
    const added = maskTermMappings(term, kind, activePrivacyMappings);
    if (added.length === 0) return;
    // Mapping changes invalidate the preview through the approval snapshot.
    setPrivacyMappings(active.id, [...activePrivacyMappings, ...added]);
    setMaskInput("");
    setSurvivingTerms([]);
    resetReview();
  }

  function removeMaskTerm(replacement: string) {
    if (!active) return;
    setPrivacyMappings(active.id, activePrivacyMappings.filter(mapping => mapping.replacement !== replacement));
    resetReview();
  }

  function toggleFileReview(name: string, reviewed: boolean) {
    setApprovalEnabled(false);
    setReviewedFileNames(current => reviewed
      ? [...new Set([...current, name])]
      : current.filter(item => item !== name));
  }

  function authorizeReviewedFiles() {
    setApprovalEnabled(false);
    try {
      approveStandardHandoff(
        activeMessages, activePrivacyMappings, selectedDateMode,
        intendedReceiver, dashboardId, validPreview,
        reviewedFileNames, providerAcknowledged, observerVariant, participantNames,
      );
      setApprovalEnabled(true);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  async function exportPack(mode: "download" | "share") {
    if (!canShare || !validPreview) {
      setStatus("error");
      return;
    }

    setStatus("working");
    try {
      const pack = approveStandardHandoff(
        activeMessages, activePrivacyMappings, selectedDateMode,
        intendedReceiver, dashboardId, validPreview,
        reviewedFileNames, providerAcknowledged, observerVariant, participantNames,
      );
      if (mode === "download") {
        // Downloading is local; it never selects an external recipient.
        downloadZip(pack.files, observerVariant);
      } else {
        const files = pack.files.map(
          (file) => new File([file.content], file.name, { type: file.type }),
        );
        const shareData: ShareData = { files };
        if (navigator.share && navigator.canShare?.(shareData)) {
          await navigator.share(shareData);
        } else {
          // Native share unavailable: fall back to one local ZIP, not four downloads.
          downloadZip(pack.files, observerVariant);
        }
      }
      setStatus("done");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setStatus("idle");
        return;
      }
      if (error instanceof StandardHandoffBlockedError) {
        setApprovalEnabled(false);
        setStatus("error");
        return;
      }
      if (error instanceof SecretExportBlockedError) {
        setStatus("error");
        return;
      }
      if (error instanceof ExportBlockedError) {
        setStatus("idle");
        return;
      }
      setStatus("error");
    }
  }

  const highCount = audit.highRisk.length;
  const secretCount = secretAudit.unmasked;
  const mediumCount = audit.mediumRisk.length;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setStatus("idle");
          setProviderAcknowledged(false);
          setObserverVariant("standard");
          setScopeMode("recent");
          setRecentCount(25);
          setRangeStart("");
          setRangeEnd("");
          resetReview();
          setOpen(true);
        }}
        aria-label={`${text.launch}${highCount > 0 ? ` · ${highCount}` : ""}`}
        className={`${DOCK_BUTTON} ${highCount > 0 ? DOCK_ALERT : mediumCount > 0 ? DOCK_WARN : DOCK_PRIMARY}`}
      >
        <span aria-hidden="true">📤</span>
        <span aria-hidden="true">{text.launchShort}{highCount > 0 ? ` ${highCount}` : ""}</span>
      </button>

      {open ? (<BodyPortal>
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/35 p-3 sm:p-6"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <section role="dialog" aria-modal="true" aria-label={text.title}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-card-border bg-white p-4 shadow-2xl sm:p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-serif text-xl font-bold text-accent-deep">
                  {text.title}
                </h2>
                <p className="mt-1 text-xs text-muted">{text.local}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full border border-card-border px-3 py-1.5 text-sm text-muted hover:border-accent"
              >
                {text.close}
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className={`rounded-xl border p-3 ${highCount > 0 ? "border-rose-300 bg-rose-50" : "border-emerald-200 bg-emerald-50"}`}>
                <div className={`text-2xl font-bold ${highCount > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                  {highCount}
                </div>
                <div className="mt-1 text-xs text-muted">{text.high}</div>
              </div>
              <div className={`rounded-xl border p-3 ${mediumCount > 0 ? "border-amber-300 bg-amber-50" : "border-card-border bg-[#faf8fc]"}`}>
                <div className={`text-2xl font-bold ${mediumCount > 0 ? "text-amber-700" : "text-accent-deep"}`}>
                  {mediumCount}
                </div>
                <div className="mt-1 text-xs text-muted">{text.medium}</div>
              </div>
            </div>

            <p className={`mt-3 rounded-xl p-3 text-sm leading-6 ${highCount > 0 || secretCount > 0 ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>
              {secretCount > 0 ? text.secrets : highCount > 0 ? text.blocked : text.ready}
            </p>
            {mediumCount > 0 ? (
              <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                {text.warning}
              </p>
            ) : null}

            <div className="mt-4 rounded-xl border border-card-border p-3">
              <h3 className="text-sm font-semibold text-accent-deep">{text.rangeTitle}</h3>
              <p className="mt-1 text-xs leading-5 text-muted">{text.rangeCaution}</p>
              <label className="mt-3 block text-xs font-semibold text-accent-deep">
                {text.rangeTitle}
                <select aria-label="Export message scope" value={scopeMode}
                  className="mt-1 block w-full rounded-lg border border-card-border bg-white p-2 text-sm"
                  onChange={event => {
                    setScopeMode(event.target.value as ChatExportScope["mode"]);
                    resetReview();
                  }}>
                  <option value="recent">{text.recentOption}</option>
                  <option value="dates">{text.datesOption}</option>
                  <option value="all">{text.allOption}</option>
                </select>
              </label>
              {scopeMode === "recent" ? (
                <label className="mt-3 block text-xs font-semibold text-accent-deep">
                  {text.recentCount}
                  <select aria-label="Recent message count" value={recentCount}
                    className="mt-1 block w-full rounded-lg border border-card-border bg-white p-2 text-sm"
                    onChange={event => {
                      setRecentCount(Number(event.target.value) as RecentExportCount);
                      resetReview();
                    }}>
                    {[25, 100, 500, 2000].map(count => (
                      <option key={count} value={count}>{count}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              {scopeMode === "dates" ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="text-xs font-semibold text-accent-deep">
                    {text.startDate}
                    <input type="date" aria-label="Export start date" value={rangeStart}
                      className="mt-1 block w-full min-w-0 rounded-lg border border-card-border bg-white p-2 text-sm"
                      onChange={event => { setRangeStart(event.target.value); resetReview(); }} />
                  </label>
                  <label className="text-xs font-semibold text-accent-deep">
                    {text.endDate}
                    <input type="date" aria-label="Export end date" value={rangeEnd}
                      className="mt-1 block w-full min-w-0 rounded-lg border border-card-border bg-white p-2 text-sm"
                      onChange={event => { setRangeEnd(event.target.value); resetReview(); }} />
                  </label>
                </div>
              ) : null}
              <p className="mt-2 text-xs text-muted">
                {text.rangeCount}: {selectedMessages.length} / {active.messages.length}
              </p>
              {!scopeValid ? <p className="mt-2 text-xs text-rose-700">{text.rangeInvalid}</p> : null}
            </div>

            <div className="mt-4">
              <h3 className="text-sm font-semibold text-accent-deep">
                {text.datePrivacy}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-muted">{text.explicit}</p>
              <div className="mt-2 space-y-2">
                {(
                  [
                    ["exact", text.exactTitle, text.exactBody],
                    ["shift_weeks", text.shiftTitle, text.shiftBody],
                    ["relative_day", text.relativeTitle, text.relativeBody],
                  ] as const
                ).map(([mode, title, body]) => (
                  <label
                    key={mode}
                    className={`block cursor-pointer rounded-xl border p-3 ${
                      dateModeKind === mode
                        ? "border-accent bg-[#faf5ff]"
                        : "border-card-border bg-[#faf8fc]"
                    }`}
                  >
                    <span className="flex items-start gap-2">
                      <input
                        type="radio"
                        name="export-date-mode"
                        value={mode}
                        checked={dateModeKind === mode}
                        onChange={() => {
                          setDateModeKind(mode);
                          // A fixed default offset is public knowledge; start from a random one.
                          if (mode === "shift_weeks") setWeekShift(randomWeekShift());
                          resetReview();
                        }}
                        className="mt-1"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-accent-deep">
                          {title}
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted">
                          {body}
                        </span>
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              {dateModeKind === "shift_weeks" ? (
                <div className="mt-2 rounded-xl border border-card-border bg-white p-3">
                  <div className="flex items-center gap-2">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-accent-deep">
                      <span>{text.weeks}</span>
                      <input
                        type="number"
                        min={-5200}
                        max={5200}
                        step={1}
                        value={weekShift}
                        onChange={(event) => {
                          setWeekShift(Number(event.target.value));
                          resetReview();
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-card-border px-2 py-1.5 font-code text-sm"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setWeekShift(randomWeekShift());
                        resetReview();
                      }}
                      className="rounded-full border border-card-border px-3 py-1.5 text-xs font-semibold text-accent-deep hover:border-accent"
                    >
                      {text.random}
                    </button>
                  </div>
                  {!shiftValid ? (
                    <p className="mt-2 text-xs text-rose-700">{text.invalidShift}</p>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="mt-4">
              <h3 className="text-sm font-semibold text-accent-deep">{text.contents}</h3>
              <ul className="mt-2 space-y-1 rounded-xl border border-card-border bg-[#faf8fc] p-3 font-code text-xs text-foreground">
                <li>chat_redacted.txt</li>
                <li>chat_redacted.jsonl</li>
                <li>analysis_index.json</li>
                <li>ChatGPT_analysis_instructions.txt</li>
              </ul>
            </div>

            <p className="mt-3 text-[11px] leading-5 text-muted">{text.caveat}</p>
            <p className="mt-2 text-[11px] leading-5 text-muted">{text.mediaCaveat}</p>
            {nameHints.fullNameMessages + nameHints.partialNameMessages > 0 ? (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-800" role="note"
                aria-label="Participant name review hint">
                {text.nameHint(nameHints.fullNameMessages, nameHints.partialNameMessages)}
              </p>
            ) : null}
            {detailHints.location + detailHints.contact > 0 ? (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-800" role="note"
                aria-label="Location and contact review hint">
                {text.detailHint(detailHints.location, detailHints.contact)}
              </p>
            ) : null}
            <div className="mt-4 rounded-xl border border-card-border p-3 text-xs">
              <label className="block font-semibold text-accent-deep">
                {text.providerTitle}
                <select value={intendedReceiver}
                  onChange={(event) => {
                    setIntendedReceiver(event.target.value as typeof intendedReceiver);
                    setProviderAcknowledged(false);
                    resetReview();
                  }}
                  className="mt-2 block w-full rounded border border-card-border bg-white p-2 text-sm">
                  <option value="temporary">{text.providerTemporary}</option>
                  <option value="regular">{text.providerRegular}</option>
                  <option value="other">{text.providerOther}</option>
                </select>
              </label>
              <p className="mt-2 leading-5 text-muted">
                {intendedReceiver === "temporary" ? text.providerTemporaryNote :
                  intendedReceiver === "regular" ? text.providerRegularNote : text.providerOtherNote}
              </p>
              <a className="mt-1 inline-block underline" target="_blank" rel="noopener noreferrer"
                href="https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt">OpenAI Data Controls</a>
              <label className="mt-3 flex items-start gap-2 leading-5">
                <input type="checkbox" className="mt-1" checked={providerAcknowledged}
                  onChange={(event) => {
                    setProviderAcknowledged(event.target.checked);
                    setApprovalEnabled(false);
                  }} />
                <span>{text.providerAck}</span>
              </label>
            </div>

            <div className="mt-4 rounded-xl border border-card-border p-3 text-xs">
              <label className="block font-semibold text-accent-deep">
                {locale === "ja" ? "観察者比較モード（実験的）" : locale === "en" ? "Observer comparison (experimental)" : "觀察者比較（實驗性）"}
                <select aria-label="Observer export variant" value={observerVariant} onChange={event => {
                  setObserverVariant(event.target.value as ObserverExportVariant);
                  resetReview();
                }} className="mt-2 block w-full rounded border border-card-border bg-white p-2 text-sm">
                  <option value="standard">{locale === "ja" ? "通常分析" : "Standard analysis"}</option>
                  <option value="original">{locale === "ja" ? "比較用・通常版" : "Comparison: original"}</option>
                  <option value="swapped">{locale === "ja" ? "比較用・話者入替版" : "Comparison: swapped"}</option>
                </select>
              </label>
              {observerVariant !== "standard" && <p className="mt-2 leading-5 text-muted">{locale === "ja" ? "PERSON_A/Bの2人だけに対応。同じ範囲・マスキング・日時設定で両方を別々に全文確認し、同一モデルの独立したチャットに4ファイルずつ送ってください。2種類を同じチャットに送らないでください。本文中のA/Bラベルも入れ替わります。" : "Exactly PERSON_A and PERSON_B required. Keep scope, masking and dates unchanged, review each variant separately, and use separate fresh sessions of the same model. Send only that variant’s four files, not both variants. Body A/B references are swapped too."}</p>}
            </div>
            <div className="mt-4 space-y-2 rounded-xl border border-card-border p-3 text-xs">
              <p className="font-semibold text-accent-deep">{text.maskTitle}</p>
              <p className="leading-5 text-muted">{text.maskInfo}</p>
              {activeRestoredMaskWords > 0 && maskWordsSaving ? (
                <p className="rounded-lg bg-emerald-50 p-2 leading-5 text-emerald-800" role="status">💾 {text.maskRestored(activeRestoredMaskWords)}</p>
              ) : null}
              <label className="flex items-start gap-2 leading-5">
                <input type="checkbox" className="mt-1" checked={maskWordsSaving}
                  onChange={event => setMaskWordsSaving(event.target.checked)} />
                <span>
                  <span className="font-semibold text-accent-deep">{text.maskSave}</span>
                  <span className="block text-muted">{text.maskSaveNote}</span>
                </span>
              </label>
              <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); addMaskTerm(maskInput, maskKind); }}>
                <input aria-label="Word to mask" value={maskInput} onChange={event => setMaskInput(event.target.value)}
                  placeholder={text.maskPlaceholder} autoComplete="off" spellCheck={false}
                  className="min-w-0 flex-1 rounded border border-card-border bg-white p-2 text-sm" />
                <select aria-label="Mask word type" value={maskKind} onChange={event => setMaskKind(event.target.value as MaskTermKind)}
                  className="rounded border border-card-border bg-white p-2 text-sm">
                  {(Object.keys(text.maskKinds) as MaskTermKind[]).map(kind => (
                    <option key={kind} value={kind}>{text.maskKinds[kind]}</option>
                  ))}
                </select>
                <button type="submit" disabled={maskInput.trim().length < 2}
                  className="rounded-full border border-accent px-3 py-2 font-semibold text-accent-deep disabled:opacity-40">{text.maskAdd}</button>
              </form>
              {maskGroups.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5" aria-label="Registered mask words">
                  {maskGroups.map(group => (
                    <li key={group.replacement} className="flex items-center gap-1 rounded-full bg-[#faf5ff] px-2 py-1">
                      <span>{group.source}</span><span className="text-muted">→ {group.replacement}</span>
                      <button type="button" onClick={() => removeMaskTerm(group.replacement)} aria-label={`${text.maskRemove} ${group.replacement}`}
                        className="ml-0.5 text-muted hover:text-rose-700">×</button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {maskCandidates.length > 0 ? (
                <div>
                  <p className="text-muted">{text.maskCandidates}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {maskCandidates.map(candidate => (
                      <button key={candidate.term} type="button" onClick={() => addMaskTerm(candidate.term, "person")}
                        className="rounded-full border border-card-border bg-white px-2 py-1 hover:border-accent">
                        {candidate.term}<span className="ml-1 tabular-nums text-muted">{candidate.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="mt-4 space-y-3 rounded-xl border border-card-border p-3">
              <p className="text-xs leading-5 text-muted">{text.previewInfo}</p>
              <button type="button" onClick={generatePreview}
                disabled={highCount > 0 || secretCount > 0 || !shiftValid || !scopeValid || status === "working"}
                className="rounded-full border border-accent px-4 py-2 text-sm font-semibold text-accent-deep disabled:opacity-40">
                {text.previewStart}
              </button>
              {status === "mask_survived" ? (
                <p className="rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-800" role="alert">{text.maskSurvived(survivingTerms.join("、"))}</p>
              ) : null}
              {status === "secret_blocked" ? (
                <p className="rounded-lg bg-rose-50 p-2 text-xs leading-5 text-rose-800" role="alert">{text.secrets}</p>
              ) : null}
              {status === "too_large" ? (
                <p className="rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-800" role="alert">{text.tooLarge}</p>
              ) : null}
              {reviewPreview && !validPreview ? (
                <p className="text-xs text-rose-700">{text.stale}</p>
              ) : null}
              {validPreview ? (
                <>
                  <div
                    className={reviewExpanded
                      ? "fixed inset-0 z-[80] m-0 flex flex-col gap-3 bg-white p-4 sm:p-8"
                      : "space-y-3"}
                    role={reviewExpanded ? "dialog" : undefined}
                    aria-modal={reviewExpanded ? true : undefined}
                    aria-label={reviewExpanded ? text.fullscreen : undefined}
                    onKeyDown={event => {
                      if (reviewExpanded && event.key === "Escape") {
                        event.stopPropagation();
                        setReviewExpanded(false);
                      }
                    }}
                  >
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {validPreview.files.map((file, index) => (
                      <button key={file.name} type="button" onClick={() => setReviewFileIndex(index)}
                        aria-pressed={reviewFileIndex === index}
                        className={`break-all rounded-lg border p-2 text-left text-[11px] ${reviewFileIndex === index ? "border-accent bg-[#faf5ff]" : "border-card-border"}`}>
                        {file.name} {reviewedFileNames.includes(file.name) ? "✓" : ""}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-accent-deep">
                      {validPreview.files[reviewFileIndex].name}
                    </span>
                    <button type="button" onClick={() => setReviewExpanded(current => !current)}
                      aria-pressed={reviewExpanded}
                      className="rounded-full border border-card-border px-3 py-1 text-xs font-semibold text-accent-deep">
                      {reviewExpanded ? text.exitFullscreen : text.fullscreen}
                    </button>
                  </div>
                  <textarea aria-label="Full selected export file preview" readOnly
                    spellCheck={false} value={validPreview.files[reviewFileIndex].content}
                    className={`w-full rounded-lg border border-card-border bg-[#faf8fc] p-3 font-code text-xs leading-5 ${reviewExpanded ? "min-h-0 flex-1 resize-none" : "h-64 resize-y"}`}
                  />
                  <p className="text-xs text-muted" aria-label="Selected file size">
                    {currentEffort.lines.toLocaleString()} {text.lines} · {currentEffort.characters.toLocaleString()} {text.characters}
                  </p>
                  {currentEffort.long ? (
                    <p className="rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-800" role="note">
                      {text.longWarning}
                    </p>
                  ) : null}
                  <label className="flex items-start gap-2 text-xs leading-5">
                    <input type="checkbox" className="mt-1"
                      checked={reviewedFileNames.includes(validPreview.files[reviewFileIndex].name)}
                      onChange={(event) =>
                        toggleFileReview(validPreview.files[reviewFileIndex].name, event.target.checked)}
                    />
                    <span>{text.reviewThis}</span>
                  </label>
                  </div>
                  <p className="text-xs text-muted">{text.reviewCount}: {reviewedFileNames.length}/4</p>
                  <button type="button" onClick={authorizeReviewedFiles}
                    disabled={!filesReviewed || !providerAcknowledged || approvalEnabled}
                    className="rounded-full border border-accent px-4 py-2 text-sm font-semibold text-accent-deep disabled:opacity-40">
                    {text.authorize}
                  </button>
                  {approvalEnabled && canShare ? (
                    <p className="text-xs text-emerald-700">{text.approved}</p>
                  ) : null}
                </>
              ) : null}
            </div>

            {observerVariant !== "standard" && validPreview && approvalEnabled && canShare && (
              <ObserverComparisonPanel key={reviewGeneration} locale={locale} files={validPreview.files} />
            )}
            <div className="mt-5 flex items-center justify-end gap-3">
              {status === "done" ? (
                <span className="text-xs text-emerald-700">{text.done}</span>
              ) : status === "error" ? (
                <span className="text-xs text-rose-700">{text.error}</span>
              ) : null}
              <button
                type="button"
                disabled={!canShare}
                onClick={() => exportPack("download")}
                className="rounded-full bg-accent-deep px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {status === "working" ? text.working : text.export}
              </button>
              <button
                type="button"
                disabled={!canShare}
                onClick={() => exportPack("share")}
                className="rounded-full border border-card-border bg-white px-3 py-2 text-xs font-semibold text-accent-deep disabled:cursor-not-allowed disabled:opacity-40"
              >
                {text.share}
              </button>
            </div>
          </section>
        </div>
      </BodyPortal>) : null}
    </>
  );
}
