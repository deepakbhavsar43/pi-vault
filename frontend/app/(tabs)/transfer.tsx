import React, { useCallback, useEffect, useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  ActivityIndicator,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { colors, spacing, radius } from "@/src/theme";
import { api, TransferItem } from "@/src/api/client";

const FILTERS = ["all", "active", "paused", "done", "failed"] as const;
type Filter = (typeof FILTERS)[number];

function statusColor(s: TransferItem["status"]) {
  switch (s) {
    case "active":
      return colors.brandPrimary;
    case "paused":
      return colors.warning;
    case "done":
      return colors.success;
    case "failed":
      return colors.error;
    default:
      return colors.onSurfaceTertiary;
  }
}

export default function Transfer() {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<TransferItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async () => {
    try {
      const rows = await api.get<TransferItem[]>("/sync/queue");
      setItems(rows);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [load]);

  const filtered = items.filter((t) => (filter === "all" ? true : t.status === filter));
  const anyActive = items.some((t) => t.status === "active");
  const anyPaused = items.some((t) => t.status === "paused");
  const anyFailed = items.some((t) => t.status === "failed");
  const anyDone = items.some((t) => t.status === "done");

  const toggleRow = async (t: TransferItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (t.status === "active") await api.post(`/sync/transfer/${t.id}/pause`);
    else if (t.status === "paused" || t.status === "failed" || t.status === "queued")
      await api.post(`/sync/transfer/${t.id}/resume`);
    load();
  };

  const cancelRow = async (t: TransferItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await api.del(`/sync/transfer/${t.id}/cancel`).catch(() =>
      api.post(`/sync/transfer/${t.id}/cancel`)
    );
    load();
  };

  const renderRow = ({ item }: { item: TransferItem }) => {
    const isPlayable = item.status === "active" || item.status === "paused" || item.status === "failed" || item.status === "queued";
    return (
      <View style={styles.row} testID={`transfer-row-${item.id}`}>
        <Image source={{ uri: item.thumb_b64 }} style={styles.thumb} contentFit="cover" />
        <View style={{ flex: 1, marginHorizontal: spacing.md }}>
          <View style={styles.rowHead}>
            <Ionicons
              name={item.direction === "upload" ? "arrow-up" : "arrow-down"}
              size={12}
              color={colors.onSurfaceSecondary}
            />
            <Text style={styles.fileName} numberOfLines={1}>
              {item.filename}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${item.progress * 100}%`, backgroundColor: statusColor(item.status) },
              ]}
            />
          </View>
          <View style={styles.rowFoot}>
            <Text style={[styles.statusText, { color: statusColor(item.status) }]}>
              {item.status === "active" && `${item.speed_mbps.toFixed(1)} MB/s`}
              {item.status === "paused" && "Paused"}
              {item.status === "done" && "Completed"}
              {item.status === "failed" && "Failed"}
              {item.status === "queued" && "Queued"}
            </Text>
            <Text style={styles.metaText}>
              {(item.size_bytes / (1024 * 1024)).toFixed(2)} MB · {Math.round(item.progress * 100)}%
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {isPlayable && (
            <Pressable
              testID={`transfer-toggle-${item.id}`}
              hitSlop={10}
              style={styles.iconBtn}
              onPress={() => toggleRow(item)}
            >
              <Ionicons
                name={item.status === "active" ? "pause" : "play"}
                size={16}
                color={colors.brandPrimary}
              />
            </Pressable>
          )}
          <Pressable
            testID={`transfer-cancel-${item.id}`}
            hitSlop={10}
            style={styles.iconBtn}
            onPress={() => cancelRow(item)}
          >
            <Ionicons name="close" size={16} color={colors.onSurfaceSecondary} />
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]} testID="transfer-screen">
      <View style={styles.header}>
        <Text style={styles.title}>Transfers</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {anyActive && (
            <Pressable
              testID="pause-all"
              onPress={async () => {
                await api.post("/sync/pause_all");
                load();
              }}
              style={[styles.headBtn, { backgroundColor: colors.warning + "22" }]}
            >
              <Text style={[styles.headBtnText, { color: colors.warning }]}>Pause all</Text>
            </Pressable>
          )}
          {(anyPaused || anyFailed) && (
            <Pressable
              testID="resume-all"
              onPress={async () => {
                await api.post("/sync/resume_all");
                load();
              }}
              style={[styles.headBtn, { backgroundColor: colors.brandTertiary }]}
            >
              <Text style={[styles.headBtnText, { color: colors.brandPrimary }]}>Resume all</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable
            key={f}
            testID={`filter-${f}`}
            onPress={() => setFilter(f)}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
          >
            <Text style={[styles.filterText, filter === f && styles.filterTextActive]}>
              {f[0].toUpperCase() + f.slice(1)}
            </Text>
          </Pressable>
        ))}
      </View>

      <FlatList
        testID="transfer-list"
        data={filtered}
        keyExtractor={(it) => it.id}
        renderItem={renderRow}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 140 }}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        ListEmptyComponent={
          loading ? (
            <View style={{ padding: 40, alignItems: "center" }}>
              <ActivityIndicator color={colors.brandPrimary} />
            </View>
          ) : (
            <View style={styles.empty} testID="transfer-empty">
              <View style={styles.emptyIcon}>
                <Ionicons name="checkmark-done" size={28} color={colors.success} />
              </View>
              <Text style={styles.emptyTitle}>All up to date</Text>
              <Text style={styles.emptySub}>No transfers in queue.</Text>
            </View>
          )
        }
        ListFooterComponent={
          anyDone ? (
            <Pressable
              testID="clear-done"
              onPress={async () => {
                await api.post("/sync/clear_done");
                load();
              }}
              style={styles.clearBtn}
            >
              <Text style={styles.clearBtnText}>Clear completed</Text>
            </Pressable>
          ) : null
        }
      />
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
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: { fontSize: 24, fontWeight: "500", color: colors.onSurface },
  headBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  headBtnText: { fontSize: 12, fontWeight: "500" },
  filters: {
    flexDirection: "row",
    paddingHorizontal: spacing.lg,
    gap: 8,
    paddingBottom: spacing.md,
  },
  filterChip: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filterChipActive: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  filterText: { fontSize: 12, color: colors.onSurfaceSecondary },
  filterTextActive: { color: colors.onBrandPrimary, fontWeight: "500" },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  thumb: { width: 50, height: 50, borderRadius: radius.sm, backgroundColor: colors.surfaceSecondary },
  rowHead: { flexDirection: "row", alignItems: "center", gap: 4 },
  fileName: { color: colors.onSurface, fontSize: 14, flex: 1 },
  progressTrack: {
    marginTop: 6,
    height: 6,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  progressFill: { height: "100%" },
  rowFoot: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  statusText: { fontSize: 11, fontWeight: "500" },
  metaText: { fontSize: 11, color: colors.onSurfaceTertiary },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  empty: { padding: 40, alignItems: "center", marginTop: 40 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { marginTop: 12, color: colors.onSurface, fontSize: 16, fontWeight: "500" },
  emptySub: { color: colors.onSurfaceTertiary, fontSize: 13, marginTop: 4 },
  clearBtn: {
    marginTop: 16,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  clearBtnText: { color: colors.onSurfaceSecondary, fontSize: 13 },
});
