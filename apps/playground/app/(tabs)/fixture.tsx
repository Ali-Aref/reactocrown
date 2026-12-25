import { NavigationContainer } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { playgroundReactNavigationRef, usePlaygroundNavigation } from "../../src/navigation";
import { C } from "../../src/theme";

type FixtureTabsParamList = {
  Stack: undefined;
  Profile: undefined;
};

type FixtureStackParamList = {
  StackHome: undefined;
  StackDetail: {
    id: string;
    token: string;
    password: string;
    customerEmail: string;
    note: string;
  };
};

const Tabs = createBottomTabNavigator<FixtureTabsParamList>();
const Stack = createNativeStackNavigator<FixtureStackParamList>();

function StackHomeScreen({
  navigation,
}: NativeStackScreenProps<FixtureStackParamList, "StackHome">) {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>React Navigation fixture</Text>
      <Text style={styles.body}>
        Real @react-navigation/native + native-stack + bottom-tabs fixture captured through an
        explicitly attached NavigationContainer ref. Register the fixture source on Setup before
        connecting; Expo Router remains the default integration.
      </Text>
      <Pressable
        testID="fixture-push-detail"
        accessibilityRole="button"
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        onPress={() =>
          navigation.navigate("StackDetail", {
            id: "demo-7",
            token: "synthetic-navigation-token",
            password: "synthetic-navigation-password",
            customerEmail: "synthetic@example.invalid",
            note: "synthetic-navigation-secret",
          })
        }
      >
        <Text style={styles.primaryButtonText}>Push fixture detail (params)</Text>
      </Pressable>
      <Text style={styles.helper}>
        Use the bottom tabs above to switch between Stack and Profile and inspect tab metadata.
      </Text>
    </ScrollView>
  );
}

function StackDetailScreen({
  navigation,
  route,
}: NativeStackScreenProps<FixtureStackParamList, "StackDetail">) {
  const { id, token, password, customerEmail, note } = route.params;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Fixture stack detail</Text>
      <View style={styles.card}>
        <Text style={styles.mono}>id: {id}</Text>
        <Text style={styles.mono}>token: {token}</Text>
        <Text style={styles.mono}>password: {password}</Text>
        <Text style={styles.mono}>customerEmail: {customerEmail}</Text>
        <Text style={styles.mono}>note: {note}</Text>
      </View>
      <Pressable
        testID="fixture-go-back"
        accessibilityRole="button"
        style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        onPress={() => navigation.goBack()}
      >
        <Text style={styles.secondaryButtonText}>Go back (stack pop)</Text>
      </Pressable>
    </ScrollView>
  );
}

function ProfileScreen() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Fixture profile tab</Text>
      <Text style={styles.body}>
        Switching tabs updates the focused tab index in the captured hierarchy without changing
        React Navigation behavior.
      </Text>
    </ScrollView>
  );
}

function FixtureStackNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: C.sidebar },
        headerTintColor: C.text,
        headerTitleStyle: { fontSize: 15 },
        contentStyle: { backgroundColor: C.bg },
      }}
    >
      <Stack.Screen
        name="StackHome"
        component={StackHomeScreen}
        options={{ title: "Fixture Stack" }}
      />
      <Stack.Screen
        name="StackDetail"
        component={StackDetailScreen}
        options={{ title: "Fixture detail" }}
      />
    </Stack.Navigator>
  );
}

export default function FixtureScreen() {
  const { extension } = usePlaygroundNavigation();

  useEffect(() => {
    if (extension.provider === "react-navigation" && playgroundReactNavigationRef.isReady()) {
      extension.report();
    }
  }, [extension]);

  return (
    <View style={styles.root}>
      <NavigationContainer
        ref={playgroundReactNavigationRef}
        onReady={() => {
          if (extension.provider === "react-navigation") {
            extension.report();
          }
        }}
      >
        <Tabs.Navigator
          screenOptions={{
            headerShown: false,
            tabBarStyle: { backgroundColor: C.sidebar, borderTopColor: C.border },
            tabBarActiveTintColor: C.primary,
            tabBarInactiveTintColor: C.muted,
            sceneStyle: { backgroundColor: C.bg },
          }}
        >
          <Tabs.Screen name="Stack" component={FixtureStackNavigator} />
          <Tabs.Screen name="Profile" component={ProfileScreen} />
        </Tabs.Navigator>
      </NavigationContainer>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  screen: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { color: C.text, fontSize: 20, fontWeight: "700" },
  body: { color: C.secondary, fontSize: 12, lineHeight: 18 },
  helper: { color: C.muted, fontSize: 11, lineHeight: 16 },
  card: {
    backgroundColor: C.surface,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    gap: 4,
  },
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
