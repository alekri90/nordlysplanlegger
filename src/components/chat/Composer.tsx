import { LinearGradient } from 'expo-linear-gradient';
import { Platform, TextInput, View } from 'react-native';

import { Icon, PressableScale } from '@/components/ui';
import { HAS_MOUSE } from '@/lib/pointer';
import { fonts, spacing, useTheme } from '@/theme';

const HIGH = 46;
/** The database stops at 2000. */
const LONGEST = 2000;

/** The field at the bottom: it grows with what is written, and the round button sends. On a computer Enter sends, and Shift + Enter is a new line. */
export function Composer({ value, onChange, onSend, placeholder }: { value: string; onChange: (text: string) => void; onSend: () => void; placeholder: string }) {
  const { colors, scheme } = useTheme();
  const ready = !!value.trim();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm }}>
      <View style={{ flex: 1, minHeight: HIGH, borderRadius: HIGH / 2, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.lg, justifyContent: 'center' }}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.primary}
          keyboardAppearance={scheme}
          accessibilityLabel={placeholder}
          multiline
          maxLength={LONGEST}
          maxFontSizeMultiplier={1.4}
          onKeyPress={(e) => {
            const key = e.nativeEvent as typeof e.nativeEvent & { shiftKey?: boolean; isComposing?: boolean };
            if (!HAS_MOUSE || key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
            e.preventDefault();
            if (ready) onSend();
          }}
          style={[
            { minWidth: 0, maxHeight: 130, fontFamily: fonts.medium, fontSize: 16, lineHeight: 21, color: colors.text, paddingTop: 11, paddingBottom: 11, textAlignVertical: 'center' },
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
          ]}
          {...(Platform.OS === 'web' ? { rows: 1 } : null)}
        />
      </View>
      <PressableScale
        onPress={onSend}
        disabled={!ready}
        haptic="light"
        scaleTo={0.9}
        accessibilityLabel="Send"
        style={{ width: HIGH, height: HIGH, borderRadius: HIGH / 2, overflow: 'hidden', backgroundColor: colors.border }}
      >
        {ready ? (
          <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="arrow-up" size={22} tint="#FFFFFF" />
          </LinearGradient>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="arrow-up" size={22} color="textTertiary" />
          </View>
        )}
      </PressableScale>
    </View>
  );
}
