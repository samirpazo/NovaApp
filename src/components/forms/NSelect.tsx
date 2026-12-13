import { NField } from '@/components/forms/NField';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem as RNRSelectItem,
  SelectTrigger,
  SelectValue as RNRSelectValue,
} from '@/components/ui/select';
import { Text } from '@/components/ui/text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { cn } from '@/lib/utils';
import { resolveThemeMode, useAppearanceStore } from '@/theme/appearance';
import { Check, ChevronDown, Search, X } from 'lucide-react-native';
import * as React from 'react';
import { FlatList, Modal, Platform, Pressable, SafeAreaView, View } from 'react-native';

type SelectValue = string | number | boolean;
type SelectItem = SelectValue | Record<string, unknown>;

export interface NSelectProps<TItem extends SelectItem = SelectItem> {
  label?: string;
  items: readonly TItem[];
  itemText?: keyof TItem | string;
  itemValue?: keyof TItem | string;
  value?: unknown;
  defaultValue?: unknown;
  onChange?: (value: unknown) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  noResultsText?: string;
  disabled?: boolean;
  loading?: boolean;
  clearable?: boolean;
  searchable?: boolean;
  modal?: boolean;
  multiple?: boolean;
  returnObject?: boolean;
  required?: boolean;
  errorMessage?: string;
  hint?: string;
  containerClassName?: string;
  portalHost?: string;
}

const getProperty = (item: SelectItem, key: string): unknown =>
  typeof item === 'object' && item !== null ? item[key] : item;

export function NSelect<TItem extends SelectItem = SelectItem>({
  label,
  items,
  itemText = 'text',
  itemValue = 'value',
  value,
  defaultValue,
  onChange,
  placeholder = 'Seleccionar...',
  searchPlaceholder = 'Buscar...',
  noResultsText = 'No hay resultados',
  disabled = false,
  loading = false,
  clearable = false,
  searchable = false,
  modal = false,
  multiple = false,
  returnObject = false,
  required,
  errorMessage,
  hint,
  containerClassName,
  portalHost,
}: NSelectProps<TItem>) {
  const preferences = useAppearanceStore((state) => state.preview);
  const systemColorScheme = useColorScheme();
  const themeMode = resolveThemeMode(preferences.Theme);
  const dark =
    themeMode === 'dark' ||
    (themeMode === 'system' && systemColorScheme === 'dark');
  const controlled = value !== undefined;
  const [internalValue, setInternalValue] = React.useState<unknown>(
    defaultValue ?? (multiple ? [] : null),
  );
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const activeValue = controlled ? value : internalValue;

  const valueOf = React.useCallback(
    (item: TItem) => getProperty(item, String(itemValue)),
    [itemValue],
  );
  const textOf = React.useCallback(
    (item: TItem) => {
      const primary = getProperty(item, String(itemText));
      if (primary != null && String(primary) !== '') return String(primary);
      if (itemText === 'text') {
        const fallback = getProperty(item, 'label');
        if (fallback != null) return String(fallback);
      }
      return '';
    },
    [itemText],
  );
  const selectedValues = React.useMemo(() => {
    const selected = multiple
      ? Array.isArray(activeValue)
        ? activeValue
        : []
      : activeValue == null
        ? []
        : [activeValue];
    return selected.map((entry) =>
      returnObject && typeof entry === 'object' && entry !== null
        ? getProperty(entry as TItem, String(itemValue))
        : entry,
    );
  }, [activeValue, itemValue, multiple, returnObject]);
  const selectedItems = React.useMemo(() => {
    return items.filter((item) =>
      selectedValues.some(
        (selected) => String(selected) === String(valueOf(item)),
      ),
    );
  }, [items, selectedValues, valueOf]);
  const filteredItems = React.useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return term
      ? items.filter((item) => textOf(item).toLocaleLowerCase().includes(term))
      : items;
  }, [items, search, textOf]);

  const emit = (next: unknown) => {
    if (!controlled) setInternalValue(next);
    onChange?.(next);
  };
  const select = (item: TItem) => {
    const result = returnObject ? item : valueOf(item);
    if (!multiple) {
      emit(result);
      setOpen(false);
      return;
    }
    const current = Array.isArray(activeValue) ? activeValue : [];
    const exists = selectedValues.some(
      (selected) => String(selected) === String(valueOf(item)),
    );
    emit(
      exists
        ? current.filter(
            (entry) =>
              String(
                returnObject && typeof entry === 'object' && entry !== null
                  ? getProperty(entry as TItem, String(itemValue))
                  : entry,
              ) !== String(valueOf(item)),
          )
        : [...current, result],
    );
  };
  const displayText = selectedItems.length
    ? selectedItems.map(textOf).join(', ')
    : '';
  const useRNRSelect =
    !searchable &&
    !modal &&
    !multiple &&
    !returnObject &&
    !clearable &&
    items.every((item) => {
      const optionValue = valueOf(item);
      return (
        typeof optionValue === 'string' ||
        typeof optionValue === 'number' ||
        typeof optionValue === 'boolean'
      );
    });

  return (
    <NField
      label={label}
      required={required}
      errorMessage={errorMessage}
      hint={hint}
      disabled={disabled}
      className={containerClassName}
    >
      {useRNRSelect ? (
        <Select
          value={
            activeValue == null
              ? undefined
              : { value: String(activeValue), label: displayText || String(activeValue) }
          }
          onValueChange={(option) => {
            if (!option) return;
            const item = items.find(
              (entry) => String(valueOf(entry)) === option.value,
            );
            if (item) emit(valueOf(item));
          }}
          disabled={disabled || loading}
        >
          <SelectTrigger
            size="sm"
            accessibilityLabel={label}
            aria-invalid={Boolean(errorMessage)}
            className={cn(
              'h-9 w-full px-2.5 font-poppins text-xs sm:h-9',
              errorMessage && 'border-destructive',
            )}
          >
            <RNRSelectValue
              placeholder={loading ? 'Cargando...' : placeholder}
              className="font-poppins text-xs"
              style={{
                color: selectedItems.length
                  ? dark
                    ? '#f1f5f9'
                    : '#18181b'
                  : dark
                    ? '#9aa4b2'
                    : '#64748b',
              }}
            />
          </SelectTrigger>
          <SelectContent portalHost={portalHost} className="w-full">
            <SelectGroup>
              {items.map((item, index) => {
                const itemVal = String(valueOf(item));
                const itemTxt = textOf(item);
                return (
                  <RNRSelectItem
                    key={`${itemVal}-${index}`}
                    value={itemVal}
                    label={itemTxt}
                  >
                    <Text className="font-poppins text-xs">{itemTxt}</Text>
                  </RNRSelectItem>
                );
              })}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : (
        <>
          <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ disabled, expanded: open }}
            disabled={disabled || loading}
            onPress={() => setOpen(true)}
            className={cn(
              'h-9 w-full flex-row items-center justify-between rounded-md border border-input bg-background px-2.5 font-poppins text-xs sm:h-9',
              errorMessage && 'border-destructive',
            )}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
            }}
          >
            <Text
              numberOfLines={1}
              className="flex-1 text-xs truncate whitespace-nowrap"
              style={[
                {
                  color: selectedItems.length
                    ? dark
                      ? '#f1f5f9'
                      : '#18181b'
                    : dark
                      ? '#9aa4b2'
                      : '#64748b',
                },
                Platform.select({
                  web: {
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    display: 'block',
                    minWidth: 0,
                  } as any,
                }),
              ]}
            >
              {loading ? 'Cargando...' : displayText}
            </Text>
            {clearable && selectedItems.length ? (
              <Pressable
                accessibilityLabel={`Limpiar ${label ?? 'seleccion'}`}
                hitSlop={8}
                onPress={(event) => {
                  event.stopPropagation();
                  emit(multiple ? [] : null);
                }}
              >
                <X
                  size={14}
                  color={dark ? '#9aa4b2' : '#64748b'}
                />
              </Pressable>
            ) : (
              <ChevronDown
                size={15}
                color={dark ? '#9aa4b2' : '#64748b'}
              />
            )}
          </Pressable>

          <Modal
            visible={open}
            transparent
            animationType="fade"
            onRequestClose={() => setOpen(false)}
          >
            <View className="flex-1 justify-end bg-black/60 sm:items-center sm:justify-center sm:p-4">
              <Pressable
                className="absolute inset-0"
                onPress={() => setOpen(false)}
                accessibilityLabel="Cerrar selector"
              />
              <SafeAreaView
                className="max-h-[82%] w-full overflow-hidden rounded-t-2xl border sm:max-w-lg sm:rounded-2xl"
                style={{
                  backgroundColor: dark ? '#1a1d21' : '#ffffff',
                  borderColor: dark ? '#2c313a' : '#dfe4ea',
                }}
              >
                <View
                  className="flex-row items-center border-b px-4 py-3.5"
                  style={{ borderColor: dark ? '#2c313a' : '#e5e9f0' }}
                >
                  <Text
                    className="flex-1 font-poppins-semibold text-sm"
                    style={{ color: dark ? '#f1f5f9' : '#18181b' }}
                  >
                    {label ?? 'Seleccionar'}
                  </Text>
                  <Pressable
                    className="h-8 w-8 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: dark ? '#252a32' : '#f1f5f9',
                    }}
                    onPress={() => setOpen(false)}
                    accessibilityLabel="Cerrar"
                  >
                    <X
                      size={16}
                      color={dark ? '#e2e8f0' : '#334155'}
                    />
                  </Pressable>
                </View>
                {searchable ? (
                  <View className="relative mx-4 my-3 justify-center">
                    <Search
                      size={16}
                      color={dark ? '#9aa4b2' : '#64748b'}
                      style={{ position: 'absolute', left: 12, zIndex: 10 }}
                    />
                    <Input
                      value={search}
                      onChangeText={setSearch}
                      placeholder={searchPlaceholder}
                      placeholderTextColor={dark ? '#8e98a6' : '#64748b'}
                      className="h-10 rounded-xl pl-9 pr-3 text-xs"
                      autoFocus
                      style={{
                        color: dark ? '#f1f5f9' : '#18181b',
                        backgroundColor: dark ? '#111315' : '#f8fafc',
                        borderColor: dark ? '#343b46' : '#cbd5e1',
                      }}
                    />
                  </View>
                ) : null}
                <FlatList
                  data={[...filteredItems]}
                  keyExtractor={(item, index) =>
                    `${String(valueOf(item))}-${index}`
                  }
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{
                    paddingHorizontal: 12,
                    paddingTop: searchable ? 2 : 10,
                    paddingBottom: 20,
                    gap: 6,
                  }}
                  ListEmptyComponent={
                    <Text
                      className="py-10 text-center text-xs"
                      style={{ color: dark ? '#8e98a6' : '#64748b' }}
                    >
                      {noResultsText}
                    </Text>
                  }
                  renderItem={({ item }) => {
                    const selected = selectedValues.some(
                      (entry) => String(entry) === String(valueOf(item)),
                    );
                    return (
                      <Pressable
                        onPress={() => select(item)}
                        className="min-h-11 flex-row items-center gap-3 rounded-xl border px-3.5 py-2.5"
                        style={{
                          backgroundColor: selected
                            ? dark
                              ? 'rgba(31, 156, 84, 0.16)'
                              : 'rgba(7, 62, 30, 0.08)'
                            : dark
                              ? '#14171a'
                              : '#f8fafc',
                          borderColor: selected
                            ? dark
                              ? 'rgba(31, 156, 84, 0.45)'
                              : 'rgba(7, 62, 30, 0.3)'
                            : dark
                              ? '#262b33'
                              : '#e2e8f0',
                        }}
                      >
                        <Text
                          className="flex-1 text-xs leading-5"
                          style={{
                            color: selected
                              ? dark
                                ? '#6ee7a8'
                                : '#073E1E'
                              : dark
                                ? '#f1f5f9'
                                : '#1e293b',
                            fontWeight: selected ? '600' : '400',
                          }}
                        >
                          {textOf(item)}
                        </Text>
                        {selected ? (
                          <Check
                            size={17}
                            color={dark ? '#34d37a' : '#073E1E'}
                          />
                        ) : null}
                      </Pressable>
                    );
                  }}
                />
              </SafeAreaView>
            </View>
          </Modal>
        </>
      )}
    </NField>
  );
}
