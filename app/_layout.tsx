import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

/**
 * GestureHandlerRootView must wrap the whole tree.
 *
 * On Android, gesture-handler recognisers inside an unwrapped tree SILENTLY DO
 * NOTHING -- no warning, no error, gestures simply never fire. That failure mode
 * is easy to misdiagnose as a broken gesture config, so it is wrapped here at the
 * root rather than around individual screens.
 *
 * It must also be the OUTERMOST element (outside SafeAreaProvider): it needs to
 * cover the full window, and `flex: 1` is required or it collapses to zero height
 * and swallows nothing.
 */
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
