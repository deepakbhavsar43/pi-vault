import React, { useCallback, useEffect, useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { colors, spacing, radius } from "@/src/theme";
import { api, PiServer, Settings, Device } from "@/src/api/client";

function Section({ title, children }: any) {
  return (
    <View style={{ marginTop: spacing.xl }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function Row({ icon, tint, label, right, onPress, testID }: any) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && onPress ? { opacity: 0.6 } : null,
      ]}
    >
      <View style={[styles.rowIcon, { backgroundColor: (tint || colors.brandPrimary) + "22" }]}>
        <Ionicons name={icon} size={16} color={tint || colors.brandPrimary} />
      </View>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={{ flex: 1 }} />
      {right}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const [server, setServer] = useState<PiServer | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    name: "My Pi 3",
    host: "",
    port: "22",
    username: "",
    auth_method: "password" as "password" | "token",
    password: "",
    api_token: "",
  });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, st, dv] = await Promise.all([
      api.get<PiServer | null>("/server").catch(() => null),
      api.get<Settings>("/settings"),
      api.get<Device[]>("/devices"),
    ]);
    setServer(s);
    setSettings(st);
    setDevices(dv);
    if (s) {
      setForm((f) => ({
        ...f,
        name: s.name,
        host: s.host,
        port: String(s.port),
        username: s.username,
        auth_method: s.auth_method,
      }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await api.post("/server/connect", {
        name: form.name,
        host: form.host,
        port: Number(form.port) || 22,
        username: form.username,
        auth_method: form.auth_method,
        password: form.auth_method === "password" ? form.password : undefined,
        api_token: form.auth_method === "token" ? form.api_token : undefined,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEditing(false);
      load();
    } catch (e: any) {
      setError(e.message || "Failed to connect");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    await api.post("/server/disconnect");
    load();
  };

  const toggle = async (key: keyof Settings) => {
    if (!settings) return;
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    await api.put("/settings", next);
    Haptics.selectionAsync();
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[styles.root, { paddingTop: insets.top }]} testID="settings-screen">
        <View style={styles.header}>
          <Text style={styles.title}>Settings</Text>
        </View>
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 140 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Server */}
          <Text style={styles.sectionTitle}>Pi Server</Text>
          <View style={styles.card}>
            {!editing ? (
              <>
                <Row
                  icon="hardware-chip"
                  label={server?.name || "Not configured"}
                  right={
                    <View
                      style={[
                        styles.connBadge,
                        { backgroundColor: server?.connected ? colors.brandSecondary : colors.surfaceSecondary },
                      ]}
                    >
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: server?.connected ? colors.success : colors.error },
                        ]}
                      />
                      <Text
                        style={{
                          fontSize: 11,
                          color: server?.connected ? colors.onBrandSecondary : colors.onSurfaceSecondary,
                          fontWeight: "500",
                        }}
                      >
                        {server?.connected ? "Online" : "Offline"}
                      </Text>
                    </View>
                  }
                />
                {server?.host ? (
                  <>
                    <Row icon="globe" label="Host" right={<Text style={styles.rowRight}>{server.host}:{server.port}</Text>} />
                    <Row icon="person" label="User" right={<Text style={styles.rowRight}>{server.username}</Text>} />
                    <Row icon="key" label="Auth" right={<Text style={styles.rowRight}>{server.auth_method === "password" ? "Password" : "API Token"}</Text>} />
                  </>
                ) : null}
                <View style={{ flexDirection: "row", gap: 8, marginTop: spacing.md, paddingHorizontal: spacing.md, paddingBottom: spacing.md }}>
                  <Pressable
                    testID="settings-edit-server"
                    style={[styles.primaryBtn]}
                    onPress={() => setEditing(true)}
                  >
                    <Text style={styles.primaryBtnText}>
                      {server?.connected ? "Edit" : "Set up server"}
                    </Text>
                  </Pressable>
                  {server?.connected && (
                    <Pressable testID="settings-disconnect" style={styles.secondaryBtn} onPress={disconnect}>
                      <Text style={styles.secondaryBtnText}>Disconnect</Text>
                    </Pressable>
                  )}
                </View>
              </>
            ) : (
              <View style={{ padding: spacing.md }}>
                <Field label="Server name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} testID="field-name" />
                <Field label="Host or IP" value={form.host} onChange={(v) => setForm({ ...form, host: v })} placeholder="192.168.1.42" testID="field-host" autoCapitalize="none" />
                <Field label="Port" value={form.port} onChange={(v) => setForm({ ...form, port: v.replace(/[^0-9]/g, "") })} keyboardType="number-pad" testID="field-port" />
                <Field label="Username" value={form.username} onChange={(v) => setForm({ ...form, username: v })} placeholder="pi" testID="field-username" autoCapitalize="none" />
                <View style={styles.authSwitcher}>
                  {(["password", "token"] as const).map((m) => (
                    <Pressable
                      key={m}
                      testID={`auth-${m}`}
                      style={[styles.authBtn, form.auth_method === m && styles.authBtnActive]}
                      onPress={() => setForm({ ...form, auth_method: m })}
                    >
                      <Text style={[styles.authBtnText, form.auth_method === m && styles.authBtnTextActive]}>
                        {m === "password" ? "Password" : "API Token"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {form.auth_method === "password" ? (
                  <Field
                    label="Password"
                    value={form.password}
                    onChange={(v) => setForm({ ...form, password: v })}
                    secureTextEntry
                    testID="field-password"
                  />
                ) : (
                  <Field
                    label="API Token"
                    value={form.api_token}
                    onChange={(v) => setForm({ ...form, api_token: v })}
                    secureTextEntry
                    testID="field-token"
                  />
                )}
                {error ? <Text style={styles.errorText}>{error}</Text> : null}
                <View style={{ flexDirection: "row", gap: 8, marginTop: spacing.md }}>
                  <Pressable
                    testID="settings-cancel"
                    style={[styles.secondaryBtn, { flex: 1 }]}
                    onPress={() => {
                      setEditing(false);
                      setError(null);
                    }}
                  >
                    <Text style={styles.secondaryBtnText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    testID="settings-connect"
                    style={[styles.primaryBtn, { flex: 1 }]}
                    disabled={connecting || !form.host || !form.username || (!form.password && !form.api_token)}
                    onPress={connect}
                  >
                    {connecting ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Connect</Text>
                    )}
                  </Pressable>
                </View>
              </View>
            )}
          </View>

          {/* Sync preferences */}
          <Section title="Sync preferences">
            <Row
              icon="wifi"
              label="Sync over Wi-Fi only"
              right={
                <Switch
                  testID="switch-wifi-only"
                  value={!!settings?.wifi_only}
                  onValueChange={() => toggle("wifi_only")}
                  trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                />
              }
            />
            <Row
              icon="refresh"
              label="Auto-sync new photos"
              right={
                <Switch
                  testID="switch-auto-sync"
                  value={!!settings?.auto_sync}
                  onValueChange={() => toggle("auto_sync")}
                  trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                />
              }
            />
            <Row
              icon="moon"
              label="Background sync"
              right={
                <Switch
                  testID="switch-bg-sync"
                  value={!!settings?.background_sync}
                  onValueChange={() => toggle("background_sync")}
                  trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                />
              }
            />
            <Row
              icon="trash"
              label="Delete from phone after upload"
              right={
                <Switch
                  testID="switch-delete-after"
                  value={!!settings?.delete_after_upload}
                  onValueChange={() => toggle("delete_after_upload")}
                  trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                />
              }
            />
          </Section>

          {/* Family devices */}
          <Section title="Family devices">
            {devices.map((d, i) => (
              <Row
                key={d.id}
                icon="phone-portrait"
                tint={d.is_current ? colors.brandPrimary : colors.info}
                label={d.name}
                right={<Text style={styles.rowRight}>{d.items_synced}</Text>}
              />
            ))}
          </Section>

          <Section title="About">
            <Row icon="information-circle" label="Version" right={<Text style={styles.rowRight}>1.0.0 · Demo</Text>} />
            <Row icon="lock-closed" label="On-device encryption" right={<Text style={styles.rowRight}>AES-256</Text>} />
          </Section>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

function Field({ label, value, onChange, placeholder, secureTextEntry, keyboardType, testID, autoCapitalize }: any) {
  return (
    <View style={{ marginTop: spacing.sm }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.onSurfaceTertiary}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize || "sentences"}
        autoCorrect={false}
        style={styles.input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  title: { fontSize: 24, fontWeight: "500", color: colors.onSurface },
  sectionTitle: {
    color: colors.onSurfaceSecondary,
    fontSize: 12,
    fontWeight: "500",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 8,
    marginLeft: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.divider,
  },
  rowIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: { color: colors.onSurface, fontSize: 15 },
  rowRight: { color: colors.onSurfaceSecondary, fontSize: 13 },
  connBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  primaryBtn: {
    flex: 1,
    height: 44,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: { color: "#fff", fontWeight: "500" },
  secondaryBtn: {
    height: 44,
    paddingHorizontal: 16,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: { color: colors.onSurfaceSecondary, fontWeight: "500" },
  fieldLabel: { color: colors.onSurfaceSecondary, fontSize: 12, marginBottom: 4 },
  input: {
    backgroundColor: colors.surfaceSecondary,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.sm,
    fontSize: 15,
    color: colors.onSurface,
  },
  errorText: { color: colors.error, fontSize: 13, marginTop: 8 },
  authSwitcher: {
    flexDirection: "row",
    marginTop: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.sm,
    padding: 3,
  },
  authBtn: { flex: 1, paddingVertical: 8, alignItems: "center", borderRadius: radius.sm - 2 },
  authBtnActive: { backgroundColor: colors.surface },
  authBtnText: { color: colors.onSurfaceSecondary, fontSize: 13 },
  authBtnTextActive: { color: colors.onSurface, fontWeight: "500" },
});
