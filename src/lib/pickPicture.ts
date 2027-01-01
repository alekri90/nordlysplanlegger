import * as ImagePicker from 'expo-image-picker';

import { reportFailure } from '@/data/failures';

/**
 * One picture from the phone, or null when nothing was chosen.
 *
 * `square` (a face, a gang) is cropped first. A plan's picture is used whole, and the card cuts it to fit: cropping makes
 * iPhone open its old picker, where some pictures never come back.
 */
export async function pickPicture({ square = false }: { square?: boolean } = {}): Promise<string | null> {
  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      ...(square
        ? { allowsEditing: true, aspect: [1, 1] as [number, number] }
        : // JPEG, never the iPhone's own format: Android and browsers can't show that one.
          { preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible }),
    });
    return result.canceled ? null : (result.assets[0]?.uri ?? null);
  } catch {
    reportFailure(new Error('Vi fikk ikke hentet bildet. Prøv et annet, eller ta et skjermbilde av det.'));
    return null;
  }
}
