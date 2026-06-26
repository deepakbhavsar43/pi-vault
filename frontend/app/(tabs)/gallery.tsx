import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Dimensions,
  ActivityIndicator,
  Modal,
} from "react-native";
import { Image } from "expo-image";
import { BlurView } from "expo-blur";
import { Ionicons } from "@expo/vector-icons";
import { FlashList } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { colors, spacing, radius } from "@/src/theme";
import { api, MediaItem, MediaList, Folder, SyncStats } from "@/src/api/client";

const COLS = 3;
const GAP = 2;

export default function Gallery() {
  const insets = useSafeAreaInsets();
  const W = Dimensions.get("window").width;
  const tileSize = (W - GAP * (COLS - 1)) / COLS;

  const [items, setItems] = useState<MediaItem[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folder, setFolder] = useState<string>("All");
  const [view, setView] = useState<"all" | "photo" | "video">("all");
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<SyncStats | null>(null);
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [previewFull, setPreviewFull] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set("limit", "120");
      if (view !== "all") params.set("type", view);
      if (folder !== "All") params.set("folder", folder);
      const [list, fld, st] = await Promise.all([
        api.get<MediaList>(`/media?${params.toString()}`),
        api.get<Folder[]>("/folders"),
        api.get<SyncStats>("/sync/stats"),
      ]);
      setItems(list.items);
      setFolders(fld);
      setStats(st);
    } finally {
      setLoading(false);
    }
  }, [view, folder]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => {
      api.get<SyncStats>("/sync/stats").then(setStats).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, []);

  const chips = useMemo(
    () => [{ name: "All", item_count: items.length } as Folder, ...folders],
    [folders, items.length]
  );

  const openPreview = async (m: MediaItem) => {
    Haptics.selectionAsync();
    setPreview(m);
    setPreviewFull(null);
    if (m.type === "photo") {
      try {
        const full = await api.get<MediaItem>(`/media/${m.id}`);
        setPreviewFull(full.full_b64 || m.thumb_b64);
      } catch {
        setPreviewFull(m.thumb_b64);
      }
    } else {
      setPreviewFull(m.thumb_b64);
    }
  };

  const pickAndUpload = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      base64: true,
      quality: 0.7,
    });
    if (res.canceled || !res.assets?.[0]?.base64) return;
    setUploading(true);
    try {
      await api.post("/media/upload", {
        filename: res.assets[0].fileName || `upload_${Date.now()}.jpg`,
        folder: folder !== "All" ? folder : "Camera",
        type: "photo",
        data_b64: res.assets[0].base64,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await load();
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setUploading(false);
    }
  };

  const renderItem = ({ item, index }: { item: MediaItem; index: number }) => {
    const isRightEdge = (index + 1) % COLS === 0;
    return (
      <Pressable
        testID={`gallery-tile-${index}`}
        onPress={() => openPreview(item)}
        style={{
          width: tileSize,
          height: tileSize,
          marginRight: isRightEdge ? 0 : GAP,
          marginBottom: GAP,
          backgroundColor: colors.surfaceSecondary,
          position: "relative",
        }}
      >
        <Image source={{ uri: item.thumb_b64 }} style={StyleSheet.absoluteFillObject} contentFit="cover" transition={150} />
        {item.type === "video" && (
          <View style={styles.videoBadge}>
            <Ionicons name="play" size={10} color="#fff" />
            <Text style={styles.videoBadgeText}>
              {item.duration_sec ? `${Math.round(item.duration_sec)}s` : ""}
            </Text>
          </View>
        )}
        <View style={styles.syncDotWrap}>
          {item.sync_status === "synced" && (
            <View style={[styles.syncDot, { backgroundColor: colors.success }]}>
              <Ionicons name="checkmark" size={10} color="#fff" />
            </View>
          )}
          {item.sync_status === "syncing" && (
            <View style={[styles.syncDot, { backgroundColor: colors.warning }]}>
              <Ionicons name="sync" size={10} color="#fff" />
            </View>
          )}
          {item.sync_status === "remote_only" && (
            <View style={[styles.syncDot, { backgroundColor: "rgba(0,0,0,0.55)" }]}>
              <Ionicons name="cloud" size={10} color="#fff" />
            </View>
          )}
        </View>
      </Pressable>
    );
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]} testID="gallery-screen">
      <BlurView
        intensity={70}
        tint="light"
        style={[styles.header, { paddingTop: spacing.md }]}
      >
        <View style={styles.headerRow}>
          <Text style={styles.title}>Gallery</Text>
          <Pressable
            testID="gallery-upload-btn"
            onPress={pickAndUpload}
            style={styles.iconBtn}
            disabled={uploading}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={colors.brandPrimary} />
            ) : (
              <Ionicons name="cloud-upload-outline" size={20} color={colors.brandPrimary} />
            )}
          </Pressable>
        </View>

        {/* Segment */}
        <View style={styles.segment} testID="gallery-segment">
          {(["all", "photo", "video"] as const).map((s) => {
            const active = view === s;
            return (
              <Pressable
                key={s}
                testID={`segment-${s}`}
                onPress={() => {
                  Haptics.selectionAsync();
                  setView(s);
                }}
                style={[styles.segmentItem, active && styles.segmentItemActive]}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {s === "all" ? "All" : s === "photo" ? "Photos" : "Videos"}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Folder chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
          testID="gallery-folders"
        >
          {chips.map((f) => {
            const active = folder === f.name;
            return (
              <Pressable
                key={f.name}
                testID={`chip-${f.name}`}
                onPress={() => {
                  Haptics.selectionAsync();
                  setFolder(f.name);
                }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {f.name}
                </Text>
                <Text style={[styles.chipCount, active && { color: colors.onBrandPrimary }]}>
                  {f.item_count}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Syncing banner */}
        {stats && stats.active > 0 && (
          <View style={styles.syncBanner} testID="gallery-syncing-banner">
            <ActivityIndicator size="small" color={colors.brandPrimary} />
            <Text style={styles.syncBannerText}>
              Syncing {stats.active} file{stats.active === 1 ? "" : "s"}…
            </Text>
          </View>
        )}
      </BlurView>

      <FlashList
        testID="gallery-grid"
        data={items}
        keyExtractor={(it) => it.id}
        renderItem={renderItem}
        numColumns={COLS}
        contentContainerStyle={{ paddingTop: 220, paddingBottom: 120 }}
        ListEmptyComponent={
          loading ? (
            <View style={{ padding: 40, alignItems: "center" }}>
              <ActivityIndicator color={colors.brandPrimary} />
            </View>
          ) : (
            <View style={styles.empty} testID="gallery-empty">
              <Ionicons name="images-outline" size={40} color={colors.onSurfaceTertiary} />
              <Text style={styles.emptyText}>No media yet</Text>
              <Pressable style={styles.emptyBtn} onPress={pickAndUpload}>
                <Text style={styles.emptyBtnText}>Upload from phone</Text>
              </Pressable>
            </View>
          )
        }
      />

      <Modal
        visible={!!preview}
        transparent
        animationType="fade"
        onRequestClose={() => setPreview(null)}
      >
        <View style={styles.previewBg}>
          <Pressable
            testID="preview-close"
            style={[styles.closeBtn, { top: insets.top + 8 }]}
            onPress={() => setPreview(null)}
          >
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
          {previewFull ? (
            <Image source={{ uri: previewFull }} style={styles.previewImg} contentFit="contain" />
          ) : (
            <ActivityIndicator color="#fff" />
          )}
          {preview && (
            <View style={[styles.previewBar, { paddingBottom: insets.bottom + 12 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.previewName}>{preview.filename}</Text>
                <Text style={styles.previewMeta}>
                  {preview.folder} · {(preview.size_bytes / 1024).toFixed(0)} KB ·{" "}
                  {new Date(preview.created_at).toLocaleDateString()}
                </Text>
              </View>
              <Pressable
                testID="preview-delete"
                onPress={async () => {
                  await api.del(`/media/${preview.id}`);
                  setPreview(null);
                  load();
                }}
                style={styles.previewAction}
              >
                <Ionicons name="trash-outline" size={20} color="#fff" />
              </Pressable>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 24, fontWeight: "500", color: colors.onSurface },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  segment: {
    marginHorizontal: spacing.lg,
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.sm,
    padding: 3,
  },
  segmentItem: { flex: 1, paddingVertical: 6, alignItems: "center", borderRadius: radius.sm - 2 },
  segmentItemActive: { backgroundColor: colors.surface },
  segmentText: { color: colors.onSurfaceSecondary, fontSize: 13 },
  segmentTextActive: { color: colors.onSurface, fontWeight: "500" },
  chipsRow: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: 8, flexDirection: "row" },
  chip: {
    flexShrink: 0,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipActive: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipText: { color: colors.onSurfaceSecondary, fontSize: 13 },
  chipTextActive: { color: colors.onBrandPrimary, fontWeight: "500" },
  chipCount: { color: colors.onSurfaceTertiary, fontSize: 11 },
  syncBanner: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.md,
  },
  syncBannerText: { color: colors.onBrandTertiary, fontSize: 13, fontWeight: "500" },
  videoBadge: {
    position: "absolute",
    bottom: 4,
    left: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.55)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  videoBadgeText: { color: "#fff", fontSize: 10 },
  syncDotWrap: { position: "absolute", bottom: 4, right: 4 },
  syncDot: { width: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  empty: { padding: 40, alignItems: "center", marginTop: 40 },
  emptyText: { marginTop: 12, color: colors.onSurfaceSecondary },
  emptyBtn: {
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.pill,
  },
  emptyBtnText: { color: "#fff", fontSize: 14, fontWeight: "500" },
  previewBg: { flex: 1, backgroundColor: "#000", justifyContent: "center" },
  previewImg: { flex: 1, width: "100%", height: "100%" },
  closeBtn: {
    position: "absolute",
    right: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  previewBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 16,
    paddingTop: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  previewName: { color: "#fff", fontSize: 14, fontWeight: "500" },
  previewMeta: { color: "#FFFFFFAA", fontSize: 12, marginTop: 2 },
  previewAction: { padding: 8 },
});
