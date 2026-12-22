import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { AppLogo, BRAND } from '@/components/brand/AppLogo';
import { AppleIcon } from '@/components/brand/BrandIcons';
import { AvatarStack, Button, Card, Divider, Icon, ListRow, PressableScale, Text, type IconName } from '@/components/ui';
import { APP_STORE_URL } from '@/lib/config';
import { formatDayMonth, formatLong, formatShort } from '@/lib/dates';
import { whereAmI } from '@/lib/getApp';
import { DEMO_HOST, DEMO_TITLE, demoOptions, demoResults } from '@/lib/landingDemo';
import { featuredCards, type TemptingCard } from '@/lib/tempting';
import { useCreateDraft } from '@/state/createDraft';
import { fonts, gutter, radius, shadows, spacing, typography, useColors } from '@/theme';
import { heading } from './heading';
import { PHOTOS } from './photos';
import { TryIt } from './TryIt';

const MAX_WIDTH = 1120;

/** What a plan holds besides the date. Only what every plan has today. */
const INSIDE: { icon: IconName; title: string; subtitle: string }[] = [
  { icon: 'users', title: 'Hvem som kommer', subtitle: 'Alle ser hvem som er med, og hvem som ikke har svart' },
  { icon: 'message-circle', title: 'Beskjeder', subtitle: '«Vi møtes ved inngangen» – og alle med appen får varsel' },
  { icon: 'bar-chart-2', title: 'Avstemninger', subtitle: 'Taco eller pizza? La gjengen bestemme' },
  { icon: 'calendar', title: 'Kalender', subtitle: 'Legg planen rett i din egen kalender' },
  { icon: 'credit-card', title: 'Utlegg', subtitle: 'Se hvem som skylder hva, og gjør opp med Vipps' },
  { icon: 'image', title: 'Bilder', subtitle: 'Alle kan dele sine bilder fra kvelden' },
];

const FOOTER: { label: string; href: Href }[] = [
  { label: 'Hjelp og kontakt', href: '/support' },
  { label: 'Personvern', href: '/personvern' },
  { label: 'Vilkår', href: '/vilkar' },
  { label: 'Barnesikkerhet', href: '/barnesikkerhet' },
];

const openAppStore = () => APP_STORE_URL && Linking.openURL(APP_STORE_URL).catch(() => {});

function plan() {
  useCreateDraft.getState().reset();
  router.push('/create');
}

function planIdea(card: TemptingCard) {
  useCreateDraft.getState().startFromIdea(card);
  router.push('/create');
}

/**
 * The front page of samlegjengen.no, for everyone who isn't signed in: what this is, the idea to try
 * on the spot, and the two ways in. Phones and computers. Only on the web (src/app/index.web.tsx);
 * the app opens on src/app/welcome.tsx as before. Follows light and dark like the rest.
 *
 * Says only what the app does today, asks no other site for anything, and counts nothing.
 */
export function Landing() {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const wide = width >= 960;
  const medium = width >= 640;
  const where = whereAmI();
  const steps = wide ? 'columns' : medium ? 'rows' : 'stacked';
  const pad = medium ? spacing.xxxl : gutter;
  const gap = wide ? 112 : 72;

  // The tab says what this is while the page shows, and just the name again further in.
  useFocusEffect(
    useCallback(() => {
      const before = document.title;
      document.title = 'Samle gjengen – finn en dag som passer alle';
      return () => {
        document.title = before;
      };
    }, []),
  );

  const options = useMemo(() => demoOptions(), []);
  const [mine, setMine] = useState<ReadonlySet<string>>(new Set());
  const results = useMemo(() => demoResults(options, mine), [options, mine]);
  const toggle = (id: string) =>
    setMine((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const inner = { width: '100%', maxWidth: MAX_WIDTH + pad * 2, alignSelf: 'center', paddingHorizontal: pad } as const;
  const h1 = width >= 1180 ? { fontSize: 68, lineHeight: 70, letterSpacing: -2.2 } : wide ? { fontSize: 54, lineHeight: 57, letterSpacing: -1.6 } : { fontSize: 44, lineHeight: 47, letterSpacing: -1.2 };
  const h2 = wide ? { fontSize: 40, lineHeight: 46, letterSpacing: -0.9 } : { fontSize: 30, lineHeight: 36, letterSpacing: -0.5 };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ overflow: 'hidden' }}>
      <View role="banner" style={[inner, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.lg }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <AppLogo size={40} />
          <Text variant="title3" style={{ fontFamily: fonts.extrabold, letterSpacing: -0.3 }}>
            {BRAND.name}
          </Text>
        </View>
        <Button title="Logg inn" variant="secondary" size="md" fullWidth={false} onPress={() => router.push('/auth')} />
      </View>

      <View role="main" style={{ gap }}>
        {/* The promise, and the idea to try. */}
        <View style={[inner, { paddingTop: wide ? spacing.xxl : spacing.lg, flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', gap: wide ? spacing.huge : 40, paddingBottom: wide ? spacing.xxl : 0 }]}>
          <View style={wide ? { flex: 1 } : { maxWidth: 600 }}>
            <Text {...heading(1)} style={[{ fontFamily: fonts.extrabold }, h1]}>
              Finn en dag som passer alle
            </Text>
            <Text color="textSecondary" style={{ marginTop: spacing.lg, maxWidth: 470, fontSize: wide ? 20 : 18, lineHeight: wide ? 30 : 27 }}>
              Velg noen dager og del lenken med gjengen. De trykker på dagene de ikke kan, og du ser hvilken dag som passer best.
            </Text>
            <View style={{ marginTop: spacing.xxl, flexDirection: medium ? 'row' : 'column', gap: spacing.md }}>
              <Button title="Planlegg noe" icon="plus" fullWidth={!medium} onPress={plan} accessibilityHint="Lag et arrangement og finn en dato som passer alle" />
              {APP_STORE_URL && where !== 'android-web' ? (
                <Button title="Hent iPhone-appen" variant="secondary" fullWidth={!medium} leading={<AppleIcon size={17} color={colors.text} />} onPress={openAppStore} />
              ) : null}
            </View>
            <Text variant="subhead" color="textSecondary" style={{ marginTop: spacing.lg, maxWidth: 440 }}>
              Gratis. Du trenger ikke konto før du sender invitasjonen, og vennene dine trenger ikke appen for å svare.
            </Text>
          </View>
          <View style={wide ? { width: 472, alignItems: 'flex-end' } : { alignItems: 'center' }}>
            <TryIt options={options} mine={mine} onToggle={toggle} results={results} overlap={wide} />
          </View>
        </View>

        {/* Three steps, with the visitor's own answer from above in the last one. */}
        <View style={[inner, { gap: wide ? 40 : spacing.xxl }]}>
          <Text {...heading(2)} style={[typography.display, h2]}>
            Slik fungerer det
          </Text>
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: wide || medium ? spacing.xxl : 40 }}>
            <Step n={1} title="Velg noen dager" body="Alle fredager, hele helger eller akkurat de dagene du vil." layout={steps}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm, maxWidth: 260 }}>
                {options.slice(0, 4).map((o) => (
                  <View key={o.id} style={{ paddingVertical: 10, paddingHorizontal: spacing.lg, borderRadius: radius.sm, backgroundColor: colors.primarySoft }}>
                    <Text variant="callout" style={{ color: colors.primaryOnSoft, fontFamily: fonts.bold }}>
                      {formatShort(o.date)}
                    </Text>
                  </View>
                ))}
              </View>
            </Step>
            <Step n={2} title="Del lenken" body="Snapchat, Messenger, WhatsApp eller SMS. Den åpnes rett i nettleseren." layout={steps}>
              <View style={[{ width: '100%', maxWidth: 248, borderRadius: radius.lg, borderBottomRightRadius: 6, overflow: 'hidden', backgroundColor: colors.surface }, shadows.md]}>
                <Image source={{ uri: PHOTOS.dinnerSmall }} style={{ width: '100%', height: 84 }} contentFit="cover" accessibilityElementsHidden />
                <View style={{ paddingHorizontal: spacing.md, paddingVertical: 10 }}>
                  <Text variant="footnote" style={{ fontFamily: fonts.bold }}>
                    {DEMO_HOST} inviterer deg til {DEMO_TITLE}
                  </Text>
                  <Text variant="caption" color="textSecondary">
                    samlegjengen.no
                  </Text>
                </View>
              </View>
            </Step>
            <Step n={3} title="Lås dagen" body="Den beste ligger øverst. Når du låser den, får alle med appen beskjed." layout={steps}>
              {results[0] ? (
                <View style={[{ width: '100%', maxWidth: 264, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.surface }, shadows.md]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.success }}>
                      <Icon name="check" size={15} color="background" />
                    </View>
                    <Text variant="headline" style={{ flex: 1 }} numberOfLines={1}>
                      {formatLong(results[0].option.date)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <AvatarStack size={28} people={['Ingrid', 'Jonas', 'Nora', 'Markus'].map((name) => ({ id: name, name }))} />
                    <Text variant="footnote" color="textSecondary">
                      {results[0].count}
                    </Text>
                  </View>
                </View>
              ) : null}
            </Step>
          </View>
        </View>

        {/* Something to do: starts a plan with the name and picture. */}
        <View style={[inner, { gap: wide ? 40 : spacing.xxl }]}>
          <View style={{ gap: spacing.sm }}>
            <Text {...heading(2)} style={[typography.display, h2]}>
              Hva frister?
            </Text>
            <Text color="textSecondary" style={{ fontSize: 18, lineHeight: 27 }}>
              Trykk på en idé, så er planen i gang.
            </Text>
          </View>
          <View style={{ flexDirection: medium ? 'row' : 'column', gap: spacing.md }}>
            {/* The first picture stands, the two others lie, so they get more of the width. */}
            {featuredCards().map((card, i) => (
              <IdeaTile key={card.key} card={card} height={wide ? 320 : medium ? 260 : 190} flex={medium ? (i ? 1.35 : 1) : undefined} />
            ))}
          </View>
        </View>

        {/* Everything else a plan holds, as the app shows it. */}
        <View style={[inner, { flexDirection: wide ? 'row' : 'column', gap: wide ? 72 : spacing.xxl, alignItems: wide ? 'center' : 'stretch' }]}>
          <View style={wide ? { flex: 1, gap: spacing.lg } : { gap: spacing.md }}>
            <Text {...heading(2)} style={[typography.display, h2]}>
              Alt om planen på ett sted
            </Text>
            <Text color="textSecondary" style={{ fontSize: 18, lineHeight: 28, maxWidth: 440 }}>
              Slutt på å lete i gruppechatten etter når, hvor og hvem. Har dere en fast gjeng, lagrer du den og velger alle med ett trykk neste gang.
            </Text>
            <Text color="textSecondary" style={{ fontSize: 18, lineHeight: 28, maxWidth: 440 }}>
              {/* The word joiner keeps «E-» and «postadressen» on one line. */}
              {'Ingen reklame og ingen følgere. E-\u2060postadressen din vises aldri for andre.'}
            </Text>
          </View>
          <Card style={[{ paddingVertical: spacing.sm }, wide ? { width: 520 } : null]}>
            {INSIDE.map((row, i) => (
              <View key={row.title}>
                {i ? <Divider /> : null}
                <ListRow icon={row.icon} title={row.title} subtitle={row.subtitle} />
              </View>
            ))}
          </Card>
        </View>

        {/* The app, and once more the way in. */}
        <View style={inner}>
          <View style={{ borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.feature, flexDirection: wide ? 'row' : 'column' }}>
            <View style={{ flex: wide ? 1 : undefined, padding: wide ? 56 : spacing.xxl, gap: spacing.lg, justifyContent: 'center' }}>
              <Text {...heading(2)} style={[typography.display, h2, { color: colors.textOnFeature }]}>
                Hvem vil du samle?
              </Text>
              <Text style={{ fontSize: 18, lineHeight: 28, color: colors.textOnFeature, opacity: 0.78, maxWidth: 440 }}>
                {where === 'android-web'
                  ? 'Android-appen er ikke ute ennå. Inntil videre bruker du Samle gjengen her i nettleseren.'
                  : `I iPhone-appen får du varsel når noen svarer på planen din, en påminnelse dagen før og neste avtale rett på hjemskjermen.${where === 'web' ? ' Har du Android, bruker du nettsiden.' : ''}`}
              </Text>
              <View style={{ flexDirection: medium ? 'row' : 'column', alignItems: medium ? 'center' : 'stretch', gap: spacing.md, marginTop: spacing.sm }}>
                <Button title="Planlegg noe" icon="plus" fullWidth={!medium} onPress={plan} />
                {APP_STORE_URL && where !== 'android-web' ? (
                  <Button title="Hent iPhone-appen" variant="light" fullWidth={!medium} leading={<AppleIcon size={17} color="#16120F" />} onPress={openAppStore} />
                ) : null}
              </View>
              {wide && where === 'web' && APP_STORE_URL ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: spacing.md }}>
                  <View style={{ padding: 10, borderRadius: radius.md, backgroundColor: '#fff' }} accessible accessibilityRole="image" accessibilityLabel="QR-kode til appen i App Store">
                    <QRCode value={APP_STORE_URL} size={88} color="#16120F" backgroundColor="#fff" />
                  </View>
                  <Text variant="callout" style={{ color: colors.textOnFeature, opacity: 0.78, maxWidth: 220 }}>
                    Pek iPhone-kameraet mot koden for å hente appen.
                  </Text>
                </View>
              ) : null}
            </View>
            {where !== 'android-web' ? <Notifications wide={wide} date={results[0]?.option.date} /> : null}
          </View>
        </View>
      </View>

      <View role="contentinfo" style={[inner, { marginTop: wide ? 72 : spacing.huge, paddingVertical: spacing.xxxl, flexDirection: wide ? 'row' : 'column', justifyContent: 'space-between', gap: spacing.lg }]}>
        <Text variant="subhead" color="textSecondary">
          Du må være minst 13 år for å opprette profil.
        </Text>
        <View role="navigation" aria-label="Om Samle gjengen" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xxl, rowGap: spacing.md }}>
          {FOOTER.map((f) => (
            <Link key={f.label} href={f.href} style={[typography.subhead, { color: colors.text, paddingVertical: spacing.xs }]}>
              {f.label}
            </Link>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

/** Side by side on a computer, picture beside the text on a tablet, picture on top on a phone. */
function Step({ n, title, body, layout, children }: { n: number; title: string; body: string; layout: 'columns' | 'rows' | 'stacked'; children: React.ReactNode }) {
  const colors = useColors();
  const rows = layout === 'rows';
  return (
    <View style={layout === 'columns' ? { flex: 1, gap: spacing.xl } : { flexDirection: rows ? 'row' : 'column', alignItems: rows ? 'center' : 'stretch', gap: rows ? spacing.xxxl : spacing.xl }}>
      <View style={{ height: 188, width: rows ? 320 : '100%', borderRadius: radius.xl, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg }}>{children}</View>
      <View style={rows ? { flex: 1 } : undefined}>
        <Text variant="title2" {...heading(3)}>
          {n}. {title}
        </Text>
        <Text color="textSecondary" style={{ marginTop: spacing.xs, fontSize: 17, lineHeight: 26 }}>
          {body}
        </Text>
      </View>
    </View>
  );
}

/** What the app tells you along the way, in its own words (the texts come from the server). */
function Notifications({ wide, date }: { wide: boolean; date?: string }) {
  const colors = useColors();
  const items = [
    { title: `Nora har svart på ${DEMO_TITLE}`, body: 'Alle har svart. Se beste dato.' },
    ...(date ? [{ title: `${DEMO_HOST} har låst ${formatDayMonth(date)}`, body: DEMO_TITLE }] : []),
    { title: `I morgen: ${DEMO_TITLE}`, body: `Kl. 18:00 · Hjemme hos ${DEMO_HOST}` },
  ];
  return (
    <LinearGradient
      colors={[colors.gradientStart, colors.gradientEnd]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: wide ? 480 : '100%', padding: wide ? spacing.huge : spacing.xxl, justifyContent: 'center', gap: spacing.md }}
    >
      {items.map((n) => (
        <View key={n.title} style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface }, shadows.md]}>
          <AppLogo size={38} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="headline">
              {n.title}
            </Text>
            <Text variant="subhead" color="textSecondary" numberOfLines={1}>
              {n.body}
            </Text>
          </View>
        </View>
      ))}
    </LinearGradient>
  );
}

function IdeaTile({ card, height, flex }: { card: TemptingCard; height: number; flex?: number }) {
  const colors = useColors();
  return (
    <PressableScale
      onPress={() => planIdea(card)}
      scaleTo={0.985}
      accessibilityLabel={`Planlegg ${card.title}`}
      style={{ height, flex, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.surfaceMuted }}
    >
      <Image source={{ uri: card.cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityElementsHidden />
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.66)']} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
      <View style={{ position: 'absolute', left: spacing.xl, right: spacing.xl, bottom: spacing.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
        <Text variant="title2" style={{ color: '#fff', flex: 1 }}>
          {card.title}
        </Text>
        <Icon name="arrow-right" size={22} tint="#fff" />
      </View>
    </PressableScale>
  );
}
