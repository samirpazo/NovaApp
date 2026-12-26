import { cn } from '@/lib/utils';
import { useColorScheme } from 'nativewind';
import * as React from 'react';
import { Platform, TextInput } from 'react-native';

type InputProps = React.ComponentProps<typeof TextInput>;

const ANDROID_TEXT_INPUT_STYLE = {
  paddingVertical: 0,
  textAlignVertical: 'center' as const,
  includeFontPadding: false,
};

const Input = React.forwardRef<React.ElementRef<typeof TextInput>, InputProps>(
  function Input({ className, editable = true, style, placeholderTextColor, ...props }, ref) {
    const { colorScheme } = useColorScheme();
    const resolvedPlaceholderColor =
      placeholderTextColor ??
      (colorScheme === 'dark' ? 'hsl(215 14% 62%)' : 'hsl(215 12% 44%)');

    return (
      <TextInput
        ref={ref}
        className={cn(
          'h-10 w-full rounded-md border border-input bg-background px-3 font-poppins text-base text-foreground',
          'placeholder:text-muted-foreground',
          Platform.select({
            web: 'outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30',
          }),
          className,
        )}
        style={
          Platform.OS === 'android'
            ? [ANDROID_TEXT_INPUT_STYLE, style]
            : style
        }
        editable={editable}
        placeholderTextColor={resolvedPlaceholderColor}
        {...props}
      />
    );
  },
);

export { Input };
export type { InputProps };
