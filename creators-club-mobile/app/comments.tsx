import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PrimaryButton } from "../components/PrimaryButton";
import { igCommentsEnabled } from "../lib/features";
import {
  addIgComment,
  addIgReply,
  deleteIgComment,
  editIgComment,
  fetchIgComments,
  type IgComment,
  type IgReply
} from "../lib/igComments";
import { createLogger } from "../lib/logger";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { toUserMessage } from "../lib/to-user-message";
import { colors, radii, shadow, spacing, typography } from "../theme/tokens";

const log = createLogger("comments");

/** What the text box at the bottom will do when submitted. */
type Draft =
  | { kind: "new" }
  | { kind: "reply"; to: IgComment }
  | { kind: "edit"; item: IgReply; parentId: string | null; hasReplies: boolean };

const NEW: Draft = { kind: "new" };

export default function CommentsScreen() {
  const { mediaId, permalink } = useLocalSearchParams<{
    mediaId: string;
    permalink?: string;
  }>();
  const { session } = useSession();
  const userId = session?.user.id;

  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [comments, setComments] = useState<IgComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(NEW);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId || !mediaId) return;
    setLoadError(null);
    try {
      const { data, error } = await supabase
        .from("creators")
        .select("ig_long_lived_token, ig_username")
        .eq("profile_id", userId)
        .maybeSingle();
      if (error) throw error;
      const accessToken = (data?.ig_long_lived_token as string | null) ?? null;
      const handle = (data?.ig_username as string | null) ?? null;
      setToken(accessToken);
      setUsername(handle);
      if (!accessToken) throw new Error("Connect Instagram first, then come back here.");
      if (!igCommentsEnabled(handle)) {
        throw new Error("Comment management is awaiting Instagram’s approval.");
      }
      setComments(await fetchIgComments(mediaId, accessToken));
    } catch (e) {
      log.error("load failed", e);
      setLoadError(toUserMessage(e));
    }
  }, [userId, mediaId]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function startDraft(next: Draft, initial = "") {
    setDraft(next);
    setText(initial);
  }

  async function onSubmit() {
    const message = text.trim();
    if (!message || !token || !mediaId || busy) return;
    setBusy(true);
    try {
      if (draft.kind === "new") {
        await addIgComment(mediaId, message, token);
      } else if (draft.kind === "reply") {
        await addIgReply(draft.to.id, message, token);
      } else {
        await editIgComment({
          mediaId,
          commentId: draft.item.id,
          parentId: draft.parentId,
          message,
          accessToken: token
        });
      }
      startDraft(NEW);
      await load();
    } catch (e) {
      log.error("submit failed", e);
      Alert.alert("Couldn’t post", toUserMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function confirmDelete(item: IgReply, replyCount: number) {
    Alert.alert(
      "Delete this comment?",
      replyCount > 0
        ? "It and its replies will be removed from Instagram. This can’t be undone."
        : "It will be removed from Instagram. This can’t be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => void onDelete(item) }
      ]
    );
  }

  async function onDelete(item: IgReply) {
    if (!token || busy) return;
    setBusy(true);
    try {
      await deleteIgComment(item.id, token);
      startDraft(NEW);
      await load();
    } catch (e) {
      log.error("delete failed", e);
      Alert.alert("Couldn’t delete", toUserMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function renderItem(item: IgReply, parent: IgComment | null) {
    const mine = !!username && item.username?.toLowerCase() === username.toLowerCase();
    const replyCount = parent ? 0 : (item as IgComment).replies.length;
    return (
      <View key={item.id} style={[styles.card, parent && styles.replyCard]}>
        <Text style={styles.author}>
          @{item.username ?? "instagram user"}
          {mine ? <Text style={styles.you}>  You</Text> : null}
        </Text>
        <Text style={styles.body}>{item.text ?? ""}</Text>
        {item.timestamp ? (
          <Text style={styles.time}>{new Date(item.timestamp).toLocaleString()}</Text>
        ) : null}
        <View style={styles.actions}>
          {!parent ? (
            <Action
              icon="arrow-undo-outline"
              label="Reply"
              disabled={busy}
              onPress={() => startDraft({ kind: "reply", to: item as IgComment })}
            />
          ) : null}
          {mine ? (
            <Action
              icon="create-outline"
              label="Edit"
              disabled={busy}
              onPress={() =>
                startDraft(
                  {
                    kind: "edit",
                    item,
                    parentId: parent?.id ?? null,
                    hasReplies: replyCount > 0
                  },
                  item.text ?? ""
                )
              }
            />
          ) : null}
          <Action
            icon="trash-outline"
            label="Delete"
            danger
            disabled={busy}
            onPress={() => confirmDelete(item, replyCount)}
          />
        </View>
      </View>
    );
  }

  const boxTitle =
    draft.kind === "new"
      ? "Add a comment"
      : draft.kind === "reply"
        ? `Reply to @${draft.to.username ?? "comment"}`
        : "Edit your comment";
  const buttonLabel =
    draft.kind === "new" ? "Post comment" : draft.kind === "reply" ? "Post reply" : "Save edit";

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: "Comments",
          headerTintColor: colors.brand.primary,
          headerStyle: { backgroundColor: colors.surface.app },
          headerTitleStyle: { ...typography.h2, color: colors.brand.primary },
          headerShadowVisible: false
        }}
      />
      <SafeAreaView style={styles.safe} edges={["bottom"]}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={90}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            {permalink ? (
              <Pressable
                accessibilityRole="link"
                style={styles.openLink}
                onPress={() => Linking.openURL(permalink).catch(() => {})}
              >
                <Ionicons name="logo-instagram" size={16} color={colors.brand.primary} />
                <Text style={styles.openLinkText}>Open this post in Instagram</Text>
              </Pressable>
            ) : null}
            {loading ? (
              <ActivityIndicator color={colors.brand.primary} />
            ) : loadError ? (
              <Text style={styles.empty}>{loadError}</Text>
            ) : comments.length === 0 ? (
              <Text style={styles.empty}>No comments yet. Add the first one below.</Text>
            ) : (
              comments.map((c) => (
                <View key={c.id}>
                  {renderItem(c, null)}
                  {c.replies.map((r) => renderItem(r, c))}
                </View>
              ))
            )}
          </ScrollView>

          {token && !loading && !loadError ? (
            <View style={styles.composer}>
              <View style={styles.composerHeader}>
                <Text style={styles.composerTitle}>{boxTitle}</Text>
                {draft.kind !== "new" ? (
                  <Pressable onPress={() => startDraft(NEW)} disabled={busy} hitSlop={8}>
                    <Text style={styles.cancel}>Cancel</Text>
                  </Pressable>
                ) : null}
              </View>
              {draft.kind === "edit" ? (
                <Text style={styles.note}>
                  Instagram doesn’t let apps change a posted comment, so saving posts
                  your new text and removes the old comment
                  {draft.hasReplies ? ", along with its replies" : ""}.
                </Text>
              ) : null}
              <TextInput
                value={text}
                onChangeText={setText}
                multiline
                editable={!busy}
                style={styles.input}
                placeholder="Write here…"
                placeholderTextColor={colors.text.muted}
              />
              <PrimaryButton
                label={buttonLabel}
                onPress={onSubmit}
                loading={busy}
                disabled={!text.trim()}
              />
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </>
  );
}

function Action({
  icon,
  label,
  onPress,
  danger,
  disabled
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? colors.feedback.dangerFg : colors.brand.primary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={[styles.action, disabled && { opacity: 0.5 }]}
    >
      <Ionicons name={icon} size={16} color={color} />
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface.app },
  content: { padding: spacing.lg, gap: spacing.sm },
  openLink: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginBottom: spacing.sm },
  openLinkText: { ...typography.caption, color: colors.brand.primary },
  empty: {
    ...typography.body,
    color: colors.text.muted,
    textAlign: "center",
    marginTop: spacing.xxl
  },
  card: {
    backgroundColor: colors.surface.card,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
    ...shadow.card
  },
  replyCard: { marginLeft: spacing.xxl },
  author: { ...typography.bodyStrong, color: colors.text.primary },
  you: { ...typography.caption, color: colors.brand.primary },
  body: { ...typography.body, color: colors.text.primary, marginTop: 2 },
  time: { ...typography.caption, color: colors.text.muted, marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.lg, marginTop: spacing.sm },
  action: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  actionText: { ...typography.caption },
  composer: {
    padding: spacing.lg,
    gap: spacing.sm,
    backgroundColor: colors.surface.card,
    borderTopWidth: 1,
    borderTopColor: colors.surface.border
  },
  composerHeader: { flexDirection: "row", justifyContent: "space-between" },
  composerTitle: { ...typography.bodyStrong, color: colors.text.primary },
  cancel: { ...typography.bodyStrong, color: colors.brand.primary },
  note: { ...typography.caption, color: colors.text.secondary },
  input: {
    ...typography.body,
    color: colors.text.primary,
    backgroundColor: colors.surface.app,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.surface.border,
    padding: spacing.md,
    maxHeight: 110
  }
});
