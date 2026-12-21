import { Component, type ComponentProps } from "react";
import { Text, View } from "react-native";
import { BillPage as Ledger } from "./BillView";

// The tab bar stays available even if the ledger fails to render.
export class BillPage extends Component<ComponentProps<typeof Ledger>, {failed: boolean}> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return <Ledger {...this.props} />;
    return <View style={{padding:14,paddingTop:16+this.props.top}}>
      {this.props.tabs}
      <Text style={{backgroundColor:"white",color:"#922b2b",padding:16,borderRadius:12,marginTop:14}}>
        账单暂时无法显示。可切回资产页后重试。
      </Text>
    </View>;
  }
}
