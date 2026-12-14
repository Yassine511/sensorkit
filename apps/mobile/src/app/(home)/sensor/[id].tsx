import Screen from '@/instrument/screen';
import { useLocalSearchParams } from 'expo-router';
export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Screen route="sensor" sensor={id} />;
}
