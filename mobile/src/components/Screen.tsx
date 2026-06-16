import React from 'react';
import {
  ScrollView,
  View,
  TouchableWithoutFeedback,
  Keyboard,
  ViewStyle,
  StatusBar,
} from 'react-native';

interface ScreenProps {
  children: React.ReactNode;
  backgroundColor?: string;
  statusBarStyle?: 'auto' | 'inverted' | 'light' | 'dark';
  statusBarColor?: string;
  style?: ViewStyle;
}

export const Screen = ({
  children,
  backgroundColor = '#fff',
  statusBarStyle = 'dark',
  statusBarColor = 'transparent',
  style,
}: ScreenProps) => {
  const statusBarStyleValue = statusBarStyle === 'dark' ? 'dark-content' :
                              statusBarStyle === 'light' ? 'light-content' : 'default';

  return (
    <View className="flex-1" style={{ backgroundColor }}>
      <StatusBar
        barStyle={statusBarStyleValue as any}
        backgroundColor={statusBarColor}
        translucent={true}
      />
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <ScrollView
          className="flex-1"
          style={style}
          contentContainerClassName="flex-grow"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </TouchableWithoutFeedback>
    </View>
  );
};
