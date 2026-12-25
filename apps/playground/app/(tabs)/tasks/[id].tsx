import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { C } from "../../../src/theme";

const SYNTHETIC_PARAMS = {
  token: "synthetic-navigation-token",
  password: "synthetic-navigation-password",
  customerEmail: "synthetic@example.invalid",
  note: "synthetic-navigation-secret",
  filter: "open",
} as const;

export default function TaskDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    id?: string;
    token?: string;
    password?: string;
    customerEmail?: string;
    note?: string;
    filter?: string;
  }>();
  const id = typeof params.id === "string" && params.id.length > 0 ? params.id : "demo-42";

  const pushAnother = () => {
    const nextId = id === "demo-42" ? "demo-99" : "demo-42";
    router.push({
      pathname: "/tasks/[id]",
      params: { id: nextId, ...SYNTHETIC_PARAMS },
    });
  };
  const replaceCurrent = () => {
    const nextId = id === "demo-42" ? "demo-99" : "demo-42";
    router.replace({
      pathname: "/tasks/[id]",
      params: { id: nextId, ...SYNTHETIC_PARAMS },
    });
  };
  const updateFilter = () => {
    router.setParams({ filter: params.filter === "open" ? "done" : "open" });
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Dynamic task route</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Route params (synthetic only)</Text>
        <Text style={styles.mono}>id: {id}</Text>
        <Text style={styles.mono}>token: {params.token ?? "not set"}</Text>
        <Text style={styles.mono}>password: {params.password ?? "not set"}</Text>
        <Text style={styles.mono}>customerEmail: {params.customerEmail ?? "not set"}</Text>
        <Text style={styles.mono}>note: {params.note ?? "not set"}</Text>
        <Text style={styles.mono}>filter: {params.filter ?? "not set"}</Text>
      </View>
      <Text style={styles.body}>
        In ReactoCrown Navigation, token, password, customerEmail and the synthetic literal secret
        are shown as [redacted]; the route path, id and filter remain visible. The snapshot and
        history record actual stack transitions without changing app navigation behavior.
      </Text>
      <Pressable
        testID="task-push-another"
        accessibilityRole="button"
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        onPress={pushAnother}
      >
        <Text style={styles.primaryButtonText}>Push another task route</Text>
      </Pressable>
      <Pressable
        testID="task-replace"
        accessibilityRole="button"
        style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        onPress={replaceCurrent}
      >
        <Text style={styles.secondaryButtonText}>Replace with other task id</Text>
      </Pressable>
      <Pressable
        testID="task-update-param"
        accessibilityRole="button"
        style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        onPress={updateFilter}
      >
        <Text style={styles.secondaryButtonText}>Toggle filter param</Text>
      </Pressable>
      <Pressable
        testID="task-go-back"
        accessibilityRole="button"
        style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        onPress={() => {
          if (router.canGoBack()) {
            router.back();
          }
        }}
      >
        <Text style={styles.secondaryButtonText}>Go back</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { color: C.text, fontSize: 20, fontWeight: "700" },
  body: { color: C.secondary, fontSize: 12, lineHeight: 18 },
  card: {
    backgroundColor: C.surface,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    gap: 4,
  },
  cardTitle: { color: C.text, fontSize: 14, fontWeight: "600", marginBottom: 4 },
  mono: { color: C.secondary, fontSize: 11, fontFamily: "monospace", lineHeight: 16 },
  primaryButton: {
    backgroundColor: C.primary,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 11,
    alignItems: "center",
  },
  primaryButtonText: { color: "#06231F", fontSize: 13, fontWeight: "700" },
  secondaryButton: {
    backgroundColor: C.elevated,
    borderColor: C.borderStrong,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
  },
  secondaryButtonText: { color: C.secondary, fontSize: 12, fontWeight: "600" },
  pressed: { opacity: 0.75 },
});
