import React from 'react';
import { View } from 'react-native';
import { AppText } from './AppText';
import { Button } from './Button';
import { colors, createStyles, SCREEN_PADDING } from '../theme';

/**
 * Last line of defence against a white screen. React still needs a class for error boundaries.
 * Texts are fixed in English + Russian because the translator may be what failed.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    if (__DEV__) console.error('UI crashed', error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={styles.center}>
        <AppText variant="h2">Something went wrong / Что-то пошло не так</AppText>
        <Button label="Try again / Повторить" onPress={() => this.setState({ hasError: false })} />
      </View>
    );
  }
}

const styles = createStyles(() => ({
  center: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: SCREEN_PADDING, gap: 16 },
}));
