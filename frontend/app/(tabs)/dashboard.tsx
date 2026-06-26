import React, { useCallback, useEffect, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  Text,
  Pressable,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { colors, spacing, radius, HERO_PI_IMAGE } from "@/src/theme";
import { api, PiServer, StorageInfo, SyncStats, Device } from "@/src/api/client";

function StoragePie({ used, total, label, color }: { used: number; total: number; label: string; color: string }) {
  const pct = Math.min(1, total > 0 ? used / total : 0);
  return (
    <View style={styles.storageRow} testID={`storage-${label.toLowerCase()}`}>
      <View style={styles.storageLabelRow}>
        <Text style={styles.storageLabel}>{label}</Text>
        <Text style={styles.storageValue}>
          {used.toFixed(1)} / {total.toFixed(0)} GB
        </Text>
      </View>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct * 100}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

function StatCard({ icon, label, value, tint, testID }: any) {
  return (
    <View style={[styles.statCard, { borderColor: colors.border }]} testID={testID}>
      <View style={[styles.statIcon, { backgroundColor: tint + "22" }]}>
        <Ionicons name={icon} size={18} color={tint} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function Dashboard() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [server, setServer] = useState<PiServer | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [stats, setStats] = useState<SyncStats | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, st, ss, dv] = await Promise.all([
        api.get<PiServer | null>("/server").catch(() => null),
        api.get<StorageInfo>("/server/storage"),
        api.get<SyncStats>("/sync/stats"),
        api.get<Device[]>("/devices"),
      ]);
      setServer(s);
      setStorage(st);
      setStats(ss);
      setDevices(dv);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [load]);

  const isConnected = !!server?.connected;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]} testID="dashboard-screen">
      <View style={styles.header}>
        <View>
          <Text style={styles.greet}>Good day</Text>
          <Text style={styles.appTitle}>PiVault</Text>
        </View>
        <Pressable
          testID="dashboard-status-pill"
          onPress={() => router.push("/(tabs)/settings")}
          style={[
            styles.statusPill,
            { backgroundColor: isConnected ? colors.brandSecondary : colors.surfaceSecondary },
          ]}
        >
          <View
            style={[
              styles.statusDot,
              { backgroundColor: isConnected ? colors.success : colors.error },
            ]}
          />
          <Text
            style={{
              color: isConnected ? colors.onBrandSecondary : colors.onSurfaceSecondary,
              fontSize: 12,
              fontWeight: "500",
            }}
          >
            {isConnected ? "Connected" : "Offline"}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero card */}
        <Pressable
          testID="dashboard-hero"
          style={styles.hero}
          onPress={() => {
            Haptics.selectionAsync();
            router.push("/(tabs)/settings");
          }}
        >
          <Image source={{ uri: HERO_PI_IMAGE }} style={styles.heroImg} contentFit="cover" transition={300} />
          <LinearGradient
            colors={["transparent", "rgba(28,28,30,0.82)"]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.heroContent}>
            <Text style={styles.heroLabel}>YOUR PI SERVER</Text>
            <Text style={styles.heroName}>{server?.name || "My Pi 3"}</Text>
            <Text style={styles.heroSub}>
              {server?.host ? `${server.username}@${server.host}:${server.port}` : "Not configured"}
            </Text>
            <View style={styles.heroBadge}>
              <Ionicons
                name={isConnected ? "shield-checkmark" : "alert-circle"}
                size={14}
                color="#fff"
              />
              <Text style={styles.heroBadgeText}>
                {isConnected ? "Online · End-to-end on LAN" : "Tap to connect"}
              </Text>
            </View>
          </View>
        </Pressable>

        {/* Storage */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Storage</Text>
          <View style={styles.card} testID="dashboard-storage-card">
            {storage ? (
              <>
                <StoragePie
                  used={storage.phone_used_gb}
                  total={storage.phone_total_gb}
                  label="Phone"
                  color={colors.warning}
                />
                <View style={{ height: spacing.md }} />
                <StoragePie
                  used={storage.pi_used_gb}
                  total={storage.pi_total_gb}
                  label="Pi"
                  color={colors.brandPrimary}
                />
              </>
            ) : (
              <ActivityIndicator />
            )}
          </View>
        </View>

        {/* Sync stats */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Sync</Text>
          <View style={styles.statsGrid}>
            <StatCard
              testID="stat-synced"
              icon="checkmark-circle"
              label="Synced"
              value={stats?.synced ?? "—"}
              tint={colors.success}
            />
            <StatCard
              testID="stat-pending"
              icon="time"
              label="Pending"
              value={stats?.pending ?? "—"}
              tint={colors.brandPrimary}
            />
            <StatCard
              testID="stat-active"
              icon="cloud-upload"
              label="Active"
              value={stats?.active ?? "—"}
              tint={colors.warning}
            />
            <StatCard
              testID="stat-failed"
              icon="warning"
              label="Failed"
              value={stats?.failed ?? "—"}
              tint={colors.error}
            />
          </View>
        </View>

        {/* Family devices */}
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Family Devices</Text>
            <Text style={styles.sectionMeta}>{devices.length} active</Text>
          </View>
          <View style={styles.card}>
            {devices.map((d, i) => (
              <View
                key={d.id}
                style={[
                  styles.deviceRow,
                  i !== devices.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.divider },
                ]}
                testID={`device-row-${i}`}
              >
                <View style={[styles.deviceIcon, { backgroundColor: colors.brandTertiary }]}>
                  <Ionicons name="phone-portrait" size={18} color={colors.brandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.deviceName}>
                    {d.name} {d.is_current ? "·" : ""}{" "}
                    {d.is_current && <Text style={{ color: colors.brandPrimary, fontSize: 12 }}>this device</Text>}
                  </Text>
                  <Text style={styles.deviceSub}>{d.items_synced} items synced</Text>
                </View>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor:
                        Date.now() - new Date(d.last_seen).getTime() < 60 * 60 * 1000
                          ? colors.success
                          : colors.onSurfaceTertiary,
                    },
                  ]}
                />
              </View>
            ))}
            {devices.length === 0 && (
              <Text style={{ color: colors.onSurfaceTertiary, padding: spacing.lg }}>No devices yet</Text>
            )}
          </View>
        </View>
      </ScrollView>

      {loading && !storage && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator color={colors.brandPrimary} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  greet: { color: colors.onSurfaceSecondary, fontSize: 12 },
  appTitle: { color: colors.onSurface, fontSize: 24, fontWeight: "500", marginTop: 2 },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  hero: {
    height: 188,
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.surfaceInverse,
  },
  heroImg: { width: "100%", height: "100%" },
  heroContent: { position: "absolute", left: 16, right: 16, bottom: 16 },
  heroLabel: { color: "#FFFFFFAA", fontSize: 11, letterSpacing: 1.4 },
  heroName: { color: "#fff", fontSize: 22, fontWeight: "500", marginTop: 4 },
  heroSub: { color: "#FFFFFFCC", fontSize: 13, marginTop: 2 },
  heroBadge: {
    flexDirection: "row",
    alignSelf: "flex-start",
    marginTop: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.18)",
    gap: 6,
    alignItems: "center",
  },
  heroBadgeText: { color: "#fff", fontSize: 12 },
  section: { marginTop: spacing.xl },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.sm },
  sectionTitle: { color: colors.onSurface, fontSize: 13, fontWeight: "500", marginBottom: spacing.sm, textTransform: "uppercase", letterSpacing: 1 },
  sectionMeta: { color: colors.onSurfaceTertiary, fontSize: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  storageRow: {},
  storageLabelRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 6 },
  storageLabel: { color: colors.onSurface, fontSize: 14 },
  storageValue: { color: colors.onSurfaceSecondary, fontSize: 13 },
  barTrack: {
    height: 8,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  barFill: { height: "100%", borderRadius: radius.pill },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  statCard: {
    width: "47%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  statValue: { color: colors.onSurface, fontSize: 22, fontWeight: "500" },
  statLabel: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: 2 },
  deviceRow: { flexDirection: "row", alignItems: "center", paddingVertical: 10, gap: 12 },
  deviceIcon: { width: 36, height: 36, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  deviceName: { color: colors.onSurface, fontSize: 15 },
  deviceSub: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: 2 },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.6)",
  },
});
