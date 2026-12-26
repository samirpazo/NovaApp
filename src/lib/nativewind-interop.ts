import { cssInterop } from 'nativewind';
import { Svg } from 'react-native-svg';

// Permite que todos los íconos de lucide-react-native (que renderizan <Svg>)
// respondan a utilidades NativeWind como text-primary-foreground, text-muted-foreground,
// text-foreground y utilidades de posicionamiento en Android/iOS.
cssInterop(Svg, {
  className: {
    target: 'style',
    nativeStyleToProp: {
      color: true,
      opacity: true,
    },
  },
});
