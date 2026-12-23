import type { BotAssistant, BotProactiveConfig } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { SettingsRow } from "../settings/components/SettingsRow";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { SettingsSection } from "../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../settings/components/SettingsSwitchRow";
import { useBotSpace } from "./useBotSpace";

const DEFAULT_PROACTIVE: BotProactiveConfig = {
  enabled: true,
  briefingEnabled: true,
  briefingTime: "09:00",
  briefingDays: "weekdays",
  briefingAutoClose: false,
  onInterrupted: "auto_resume",
  onStall: "notify",
  stallMinutes: 60,
  systemAlerts: true,
  quietEnabled: true,
  quietStart: "22:00",
  quietEnd: "09:00",
  syncFeishu: true,
  autoTidyMemory: true,
  backgroundModel: null,
  dailyRunLimit: 20,
};

export function SettingsSpaceRouteScreen() {
  const gt = useGT();
  const space = useBotSpace();
  const [error, setError] = useState<string | null>(null);
  const [briefingSent, setBriefingSent] = useState(false);

  const proactive = space.snapshot?.proactive ?? DEFAULT_PROACTIVE;
  const assistants = space.snapshot?.assistants ?? [];

  const updateProactive = async (patch: Partial<BotProactiveConfig>) => {
    setError(null);
    const err = await space.command({
      type: "saveProactive",
      config: { ...proactive, ...patch },
    });
    if (err !== null) setError(err);
  };

  const toggleAssistantMemory = async (assistant: BotAssistant, nextEnabled: boolean) => {
    setError(null);
    const err = await space.command({
      type: "saveAssistant",
      assistant: { ...assistant, memoryEnabled: nextEnabled },
    });
    if (err !== null) setError(err);
  };

  const triggerBriefing = async () => {
    setError(null);
    const err = await space.command({ type: "triggerBriefingNow" });
    if (err !== null) {
      setError(err);
      return;
    }
    setBriefingSent(true);
    setTimeout(() => setBriefingSent(false), 2500);
  };

  return (
    <SettingsScreen title={gt`Space`}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 32 }}>
        {error || space.error ? (
          <View className="px-4 pb-3">
            <ErrorBanner message={error ?? space.error ?? ""} />
          </View>
        ) : null}

        {space.environmentId === null ? (
          <View className="px-6 py-12">
            <EmptyState
              title={gt`No Trima server connected`}
              detail={gt`Connect to an Trima desktop server to manage Space assistants and proactive rules.`}
              variant="plain"
            />
          </View>
        ) : space.snapshot === null && space.isPending ? (
          <View className="items-center py-12">
            <AppActivityIndicator />
          </View>
        ) : (
          <>
            <SettingsSection title={gt`Assistants`}>
              {assistants.map((assistant) => (
                <SettingsSwitchRow
                  key={assistant.id}
                  label={assistant.name}
                  subtitle={[
                    assistant.modelSelection?.model,
                    assistant.tagline || gt`Cross-session memory`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  value={assistant.memoryEnabled !== false}
                  onValueChange={(next) => void toggleAssistantMemory(assistant, next)}
                />
              ))}
            </SettingsSection>

            <SettingsSection title={gt`Proactive`}>
              <SettingsSwitchRow
                label={gt`Proactive alerts`}
                subtitle={gt`Monitor stalled or interrupted tasks`}
                value={proactive.enabled}
                onValueChange={(enabled) => void updateProactive({ enabled })}
              />
              <SettingsSwitchRow
                label={gt`Auto-resume interrupted tasks`}
                subtitle={gt`Continue from the last step after recovery`}
                value={proactive.onInterrupted === "auto_resume"}
                onValueChange={(on) =>
                  void updateProactive({ onInterrupted: on ? "auto_resume" : "notify" })
                }
              />
              <SettingsSwitchRow
                label={gt`Daily briefing`}
                subtitle={gt`${{ time: proactive.briefingTime }} to supervisor DM`}
                value={proactive.briefingEnabled}
                onValueChange={(briefingEnabled) => void updateProactive({ briefingEnabled })}
              />
              <SettingsSwitchRow
                label={gt`Agent auto-close`}
                subtitle={gt`Archive completed items automatically during briefing`}
                value={proactive.briefingAutoClose === true}
                onValueChange={(briefingAutoClose) => void updateProactive({ briefingAutoClose })}
              />
              <SettingsSwitchRow
                label={gt`Feishu sync`}
                subtitle={gt`Forward approvals and alerts to Feishu`}
                value={proactive.syncFeishu}
                onValueChange={(syncFeishu) => void updateProactive({ syncFeishu })}
              />
              <SettingsSwitchRow
                label={gt`Quiet hours`}
                subtitle={`${proactive.quietStart} – ${proactive.quietEnd}`}
                value={proactive.quietEnabled}
                onValueChange={(quietEnabled) => void updateProactive({ quietEnabled })}
              />
              <SettingsRow
                icon="arrow.up.right"
                label={briefingSent ? gt`Briefing sent` : gt`Send briefing now`}
                onPress={() => void triggerBriefing()}
              />
            </SettingsSection>
          </>
        )}
      </ScrollView>
    </SettingsScreen>
  );
}
