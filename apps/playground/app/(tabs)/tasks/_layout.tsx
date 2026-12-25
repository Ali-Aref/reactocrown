import { Stack } from "expo-router";
import { C } from "../../../src/theme";

export default function TasksStackLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: C.sidebar },
        headerTintColor: C.text,
        headerTitleStyle: { fontSize: 15 },
        contentStyle: { backgroundColor: C.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title: "Tasks" }} />
      <Stack.Screen name="[id]" options={{ title: "Task detail" }} />
    </Stack>
  );
}
