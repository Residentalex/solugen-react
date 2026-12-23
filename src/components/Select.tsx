import { Select as AntSelect } from 'antd';
import type { SelectProps } from 'antd';
import type { BaseOptionType, DefaultOptionType } from 'antd/es/select';

const SELECT_LIST_HEIGHT = 170;

function SelectImpl<ValueType, OptionType extends BaseOptionType | DefaultOptionType = DefaultOptionType>(
  props: SelectProps<ValueType, OptionType>
) {
  const { listHeight = SELECT_LIST_HEIGHT, showSearch = true, ...rest } = props;

  // Si el caller usa `options` (array) y no definio `optionFilterProp` ni `filterOption`,
  // se busca por label visible y por value/codigo. Con children (Select.Option) no se
  // fuerza `optionFilterProp` para conservar el filtrado nativo por texto del children.
  const optionFilterProp =
    Array.isArray(rest.options) &&
    rest.optionFilterProp === undefined &&
    rest.filterOption === undefined
      ? (['label', 'value'] as SelectProps<ValueType, OptionType>['optionFilterProp'])
      : rest.optionFilterProp;

  return (
    <AntSelect<ValueType, OptionType>
      listHeight={listHeight}
      showSearch={showSearch}
      {...rest}
      optionFilterProp={optionFilterProp}
    />
  );
}

SelectImpl.Option = AntSelect.Option;
SelectImpl.OptGroup = AntSelect.OptGroup;

export { SelectImpl as Select };
