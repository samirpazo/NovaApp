import { useAuthStore } from '@/auth';
import {
  getArcoEmail,
  getPrivacyUrl,
  installationBranding,
} from '@/lib/installationBranding';
import { ProfileAvatar } from '@/components/account/profile-avatar';
import { NButton } from '@/components/forms/NButton';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { loadMyProfilePhoto } from '@/lib/person-photo';
import { useRouter } from 'expo-router';
import {
  ChevronRight,
  ExternalLink,
  Hash,
  IdCard,
  LogOut,
  Mail,
  MapPin,
  Palette,
  Phone,
  ShieldCheck,
  UserRound,
} from 'lucide-react-native';
import * as React from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

interface AccountRowProps {
  icon: typeof UserRound;
  label: string;
  value: string;
}

function AccountRow({ icon: Icon, label, value }: AccountRowProps) {
  return (
    <View className="flex-row items-center gap-2.5 border-b border-border py-2.5 last:border-b-0">
      <View className="h-8 w-8 items-center justify-center rounded-md bg-muted">
        <Icon
          size={15}
          className="text-muted-foreground"
        />
      </View>
      <View className="min-w-0 flex-1">
        <Text variant="caption">{label}</Text>
        <Text
          variant="small"
          numberOfLines={1}
        >
          {value}
        </Text>
      </View>
    </View>
  );
}

export default function ProfileTab() {
  const router = useRouter();
  const { Session, signOut } = useAuthStore();
  const user = Session?.User;
  const displayName = user?.FullName || user?.UsrName || 'Usuario';
  const qrValue = `nova:user:${user?.UsrID ?? 0}`;
  const [photo, setPhoto] = React.useState<string | null>(null);
  const [confirmVisible, setConfirmVisible] = React.useState(false);
  const [isSigningOut, setIsSigningOut] = React.useState(false);
  const location = [user?.PaiName, user?.PrvName, user?.DtrName, user?.DptName]
    .filter((value): value is string => !!value && value.trim().length > 0)
    .join(' · ');

  React.useEffect(() => {
    let cancelled = false;
    void loadMyProfilePhoto().then((source) => {
      if (!cancelled) setPhoto(source);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.UsrID]);

  const logout = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
      setConfirmVisible(false);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.location.replace('/login');
      } else {
        router.replace('/login');
      }
    } finally {
      setIsSigningOut(false);
    }
  };

  const confirmLogout = () => {
    setConfirmVisible(true);
  };

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="mx-auto w-full max-w-3xl gap-3 pb-20 pt-3"
      showsVerticalScrollIndicator={false}
    >
      <View>
        <Text className="font-poppins-semibold text-lg">Perfil</Text>
        <Text variant="caption">Cuenta, identificación y preferencias</Text>
      </View>

      <View className="flex-row items-center gap-3 py-1">
        <ProfileAvatar
          source={photo}
          name={displayName}
          size={48}
        />
        <View className="min-w-0 flex-1">
          <Text
            className="font-poppins-semibold text-base"
            numberOfLines={1}
          >
            {displayName}
          </Text>
          <View className="mt-0.5 flex-row items-center gap-1.5">
            <View className="h-2 w-2 rounded-full bg-success" />
            <Text variant="caption">Sesión activa</Text>
          </View>
        </View>
      </View>

      <Card className="px-3">
        <AccountRow
          icon={UserRound}
          label="Usuario"
          value={user?.UsrName || 'No registrado'}
        />
        <AccountRow
          icon={Mail}
          label="Correo"
          value={user?.UsrEmail || 'No registrado'}
        />
        <AccountRow
          icon={Hash}
          label="Identificador"
          value={String(user?.UsrID ?? 'No registrado')}
        />
        {user?.PrsDocumentNumber ? (
          <AccountRow
            icon={IdCard}
            label={
              user.TypeDocumentName
                ? `${user.TypeDocumentName}`
                : 'Documento'
            }
            value={user.PrsDocumentNumber}
          />
        ) : null}
        {user?.PrsPhone ? (
          <AccountRow
            icon={Phone}
            label="Teléfono"
            value={user.PrsPhone}
          />
        ) : null}
        {location ? (
          <AccountRow
            icon={MapPin}
            label="Ubicación"
            value={location}
          />
        ) : null}
      </Card>

      <Card className="items-center gap-2.5 p-3">
        <View className="flex-row items-center gap-2 self-stretch">
          <ShieldCheck
            size={16}
            className="text-primary"
          />
          <View className="min-w-0 flex-1">
            <Text variant="small">Credencial QR</Text>
            <Text variant="caption">
              Identifica tu cuenta dentro de {installationBranding.name}
            </Text>
          </View>
        </View>
        <View className="rounded-md bg-white p-2.5">
          <QRCode
            value={qrValue}
            size={120}
            color="#18181b"
            backgroundColor="#ffffff"
          />
        </View>
        <Text
          variant="caption"
          className="text-center"
        >
          Presenta este código cuando un proceso de {installationBranding.name}{' '}
          lo solicite
        </Text>
      </Card>

      <View className="gap-2">
        <Text variant="small">Preferencias y privacidad</Text>
        <NButton
          className="h-10 justify-start px-3"
          variant="outline"
          onPress={() => router.push('/appearance')}
        >
          <Palette
            size={16}
            className="text-primary"
          />
          <Text className="min-w-0 flex-1 text-left">
            Personalizar apariencia
          </Text>
          <ChevronRight
            size={16}
            className="text-muted-foreground"
          />
        </NButton>
        <NButton
          className="h-10 justify-start px-3"
          variant="outline"
          onPress={() => void Linking.openURL(getPrivacyUrl())}
        >
          <ShieldCheck
            size={16}
            className="text-primary"
          />
          <Text className="min-w-0 flex-1 text-left">
            Política de privacidad
          </Text>
          <ExternalLink
            size={14}
            className="text-muted-foreground"
          />
        </NButton>
        <NButton
          className="h-auto min-h-11 justify-start px-3 py-2.5"
          variant="outline"
          onPress={() =>
            void Linking.openURL(
              `mailto:${getArcoEmail()}?subject=${encodeURIComponent(`Solicitud ARCO — ${installationBranding.appName}`)}`,
            )
          }
        >
          <Mail
            size={16}
            className="text-primary"
          />
          <View className="min-w-0 flex-1">
            <Text className="text-left">Ejercer derechos ARCO</Text>
            <Text
              variant="caption"
              numberOfLines={1}
              className="text-left text-muted-foreground"
            >
              {getArcoEmail()}
            </Text>
          </View>
          <ExternalLink
            size={14}
            className="text-muted-foreground"
          />
        </NButton>
      </View>

      <NButton
        className="h-10"
        variant="ghost"
        onPress={confirmLogout}
        disabled={isSigningOut}
      >
        <LogOut
          size={16}
          className="text-destructive"
        />
        <Text className="text-destructive">Cerrar sesión</Text>
      </NButton>

      <Modal
        visible={confirmVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSigningOut) setConfirmVisible(false);
        }}
      >
        <Pressable
          className="flex-1 items-center justify-center bg-black/60 px-6"
          onPress={() => {
            if (!isSigningOut) setConfirmVisible(false);
          }}
        >
          <Pressable
            onPress={(event) => event.stopPropagation()}
            className="w-full max-w-sm"
          >
            <Card className="gap-4 p-5">
              <View className="gap-1.5">
                <Text className="font-poppins-semibold text-base">
                  Cerrar sesión
                </Text>
                <Text
                  variant="caption"
                  className="leading-5"
                >
                  ¿Deseas cerrar la sesión actual en este dispositivo?
                </Text>
              </View>
              <View className="flex-row justify-end gap-2">
                <NButton
                  variant="outline"
                  className="h-9 px-3.5"
                  disabled={isSigningOut}
                  onPress={() => setConfirmVisible(false)}
                >
                  <Text>Cancelar</Text>
                </NButton>
                <NButton
                  variant="destructive"
                  className="h-9 px-3.5"
                  disabled={isSigningOut}
                  onPress={() => void logout()}
                >
                  <Text className="text-destructive-foreground">
                    {isSigningOut ? 'Cerrando...' : 'Cerrar sesión'}
                  </Text>
                </NButton>
              </View>
            </Card>
          </Pressable>
        </Pressable>
      </Modal>

      <View className="items-center gap-0.5 pt-2 opacity-60">
        <Text className="font-poppins-semibold text-[10px] tracking-[0.5px] text-muted-foreground">
          {installationBranding.legalName}
        </Text>
        <Text className="font-poppins text-[10px] text-muted-foreground">
          RUC {installationBranding.taxId} · Tecnología NOVACORE DIGITAL S.A.C.S.
        </Text>
      </View>
    </ScrollView>
  );
}
